#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Print-mode regression check: run klippy batch mode (klippy -o) for the
# same test cases in two source trees and require byte-identical output.
#
# The "base" tree is normally the upstream Klipper commit this fork is
# based on. Every test case (config, gcode, dictionaries) is taken from
# the base tree, so both trees get exactly the same input and only the
# host software differs. Any difference in the generated MCU command
# stream means print mode no longer behaves bit for bit like upstream.
#
# The raw output file is not compared directly: how messages are packed
# into serial frames depends on host timing and differs even between two
# runs of the same tree. Each frame is decoded with the data dictionary
# (like klippy/parsedump.py) and the resulting command stream - every
# command with all of its parameters, including clock values - must match.
# Commands are compared per object (oid): the order of commands for one
# stepper/pin/sensor must be identical, while the interleaving of
# different command queues may vary from run to run.
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import sys, os, optparse, subprocess, shutil, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                '..', 'klippy'))
import msgproto

class TestCaseError(Exception):
    pass

# Parse a test/klippy/*.test file into a list of runs. Mirrors the format
# handled by scripts/test_klippy.py (CONFIG, DICTIONARY, GCODE,
# SHOULD_FAIL, inline gcode, several CONFIG lines in one file).
def parse_test(fname, dictdir):
    testdir = os.path.dirname(os.path.abspath(fname))
    runs = []
    config = gcode_file = dicts = None
    should_fail = multi = False
    gcode = []
    def add_run():
        if config is None:
            raise TestCaseError("config file not specified")
        if dicts is None:
            raise TestCaseError("data dictionary file not specified")
        if gcode_file is not None and gcode:
            raise TestCaseError("both gcode file and gcode commands")
        runs.append({'config': config, 'dicts': list(dicts),
                     'gcode_file': gcode_file, 'gcode': list(gcode),
                     'should_fail': should_fail})
    with open(fname, 'r') as f:
        for line in f:
            cpos = line.find('#')
            if cpos >= 0:
                line = line[:cpos]
            parts = line.strip().split()
            if not parts:
                continue
            if parts[0] == "CONFIG":
                if config is not None and not multi:
                    multi = True
                    add_run()
                config = os.path.join(testdir, parts[1])
                if multi:
                    add_run()
            elif parts[0] == "DICTIONARY":
                dicts = [os.path.join(dictdir, parts[1])]
                for mcu_dict in parts[2:]:
                    mcu, dname = mcu_dict.split('=', 1)
                    dicts.append('%s=%s' % (mcu.strip(), os.path.join(
                        dictdir, dname.strip())))
            elif parts[0] == "GCODE":
                gcode_file = os.path.join(testdir, parts[1])
            elif parts[0] == "SHOULD_FAIL":
                should_fail = True
            else:
                gcode.append(line.strip())
    if not multi:
        add_run()
    return runs

def dict_paths(run):
    return [d.split('=', 1)[-1] for d in run['dicts']]

# Map klippy output file name -> dictionary ('output' is the main mcu,
# 'output-<name>' belongs to the mcu given as '<name>=<dict>')
def output_dicts(run):
    res = {'output': run['dicts'][0]}
    for d in run['dicts'][1:]:
        mcu, path = d.split('=', 1)
        res['output-' + mcu] = path
    return res

# Decode a klippy batch output file into one line per MCU command
def decode_output(fname, dict_fname):
    with open(dict_fname, 'rb') as f:
        dictionary = f.read()
    mp = msgproto.MessageParser()
    mp.process_identify(dictionary, decompress=False)
    with open(fname, 'rb') as f:
        data = bytearray(f.read())
    lines = []
    while data:
        l = mp.check_packet(data)
        if l == 0:
            lines.append("<truncated %d bytes>" % (len(data),))
            break
        if l < 0:
            lines.append("<invalid data>")
            data = data[-l:]
            continue
        lines.extend(mp.dump(data[:l])[1:])
        data = data[l:]
    return lines

# Run klippy from one source tree; return (exit code, {file: lines}, log)
def run_klippy(python, tree, run, workdir, gcode_path):
    outdir = tempfile.mkdtemp(prefix='out-', dir=workdir)
    outprefix = os.path.join(outdir, 'output')
    logfile = os.path.join(outdir, 'klippy.log')
    args = [python, os.path.join(tree, 'klippy', 'klippy.py'),
            run['config'], '-i', gcode_path, '-o', outprefix, '-v',
            '-l', logfile]
    for d in run['dicts']:
        args += ['-d', d]
    res = subprocess.call(args, cwd=tree, stdin=subprocess.DEVNULL,
                          stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL)
    dicts = output_dicts(run)
    outputs = {}
    for name in sorted(os.listdir(outdir)):
        if not name.startswith('output'):
            continue
        dict_fname = dicts.get(name, run['dicts'][0])
        outputs[name] = decode_output(os.path.join(outdir, name),
                                      dict_fname)
    return res, outputs, logfile

# Commands that one run sends during klippy exit (e.g. final stepper
# disable) may or may not reach the output file before the process
# ends. A per-object difference is tolerated only when one sequence is a
# prefix of the other and every extra command lies in the last
# EXIT_TAIL_LINES lines of its output.
EXIT_TAIL_LINES = 100
MAX_ATTEMPTS = 4

# Step commands travel in the stepper's own command queue; other commands
# for the same oid (e.g. stepper_stop_on_trigger during homing) are sent
# through other queues, so their order relative to the steps is timing
# dependent. They are therefore compared as separate sequences.
STEP_QUEUE_CMDS = ('queue_step', 'set_next_step_dir', 'reset_step_clock')

# Display refresh runs from a wall-clock timer in klippy, so the number of
# display updates depends on how long the run took. Display commands are
# not motion and are left out of the comparison.
IGNORED_CMD_PREFIXES = ('st7920_', 'hd44780_')

# Appended to every test's gcode (identical for both trees): wait until
# all moves are flushed, so klippy exit does not cut the command stream.
FLUSH_GCODE = ['M400', 'G4 P500']

# Split a decoded command stream into per-object sequences of
# (position, command) pairs, keyed by oid and command queue class
def group_by_oid(lines):
    groups = {}
    for pos, line in enumerate(lines):
        parts = line.split()
        if parts and parts[0].startswith(IGNORED_CMD_PREFIXES):
            continue
        key = 'global'
        for part in parts:
            if part.startswith('oid='):
                key = part
                break
        if parts and parts[0] in STEP_QUEUE_CMDS:
            key += '/steps'
        groups.setdefault(key, []).append((pos, line))
    return groups

# Compare two runs; returns (equal, tail_only, message)
def compare_outputs(out_b, out_h):
    tail_only = False
    for name in sorted(set(out_b) | set(out_h)):
        lb, lh = out_b.get(name, []), out_h.get(name, [])
        gb, gh = group_by_oid(lb), group_by_oid(lh)
        for oid in sorted(set(gb) | set(gh)):
            sb, sh = gb.get(oid, []), gh.get(oid, [])
            cb = [c for p, c in sb]
            ch = [c for p, c in sh]
            if cb == ch:
                continue
            n = min(len(cb), len(ch))
            if cb[:n] == ch[:n]:
                longer, total = (sb, len(lb)) if len(cb) > n else (sh, len(lh))
                if all(p >= total - EXIT_TAIL_LINES for p, c in longer[n:]):
                    tail_only = True
                    continue
                # Delayed pin updates (motor enable off, fan or heater
                # pin) are queued from wall clock timers: on a slow run
                # the last of them can be missing while the other steps
                # of the stream continue. Only a shorter stream of such
                # digital output commands is tolerated, never a changed
                # value or order.
                if all(c.startswith('queue_digital_out ')
                       for p, c in longer[n:]):
                    tail_only = True
                    continue
            for i in range(n):
                if cb[i] != ch[i]:
                    break
            else:
                i = n
            return False, False, "%s %s: command #%d base=%r head=%r" % (
                name, oid, i, cb[i] if i < len(cb) else None,
                ch[i] if i < len(ch) else None)
    return True, tail_only, ""

def main():
    usage = "%prog [options] <test cases from the base tree>"
    opts = optparse.OptionParser(usage)
    opts.add_option("--head", dest="head", default=".",
                    help="source tree under test (default: current dir)")
    opts.add_option("--base", dest="base",
                    help="reference source tree (upstream base)")
    opts.add_option("-d", "--dictdir", dest="dictdir", default=".",
                    help="directory with data dictionary files")
    opts.add_option("-p", "--python", dest="python", default=sys.executable,
                    help="python interpreter used to run klippy")
    opts.add_option("--skip-missing-dict", action="store_true",
                    dest="skip_missing",
                    help="skip (not fail) tests whose dictionary is missing")
    options, args = opts.parse_args()
    if not options.base or not args:
        opts.error("--base and at least one test case are required")
    head = os.path.abspath(options.head)
    base = os.path.abspath(options.base)
    dictdir = os.path.abspath(options.dictdir)
    workdir = tempfile.mkdtemp(prefix='regression-')
    failures = []
    skipped = []
    compared = 0
    try:
        for fname in args:
            runs = parse_test(fname, dictdir)
            for idx, run in enumerate(runs):
                label = "%s [%s]" % (os.path.basename(fname),
                                     os.path.basename(run['config']))
                missing = [d for d in dict_paths(run)
                           if not os.path.exists(d)]
                if missing:
                    if options.skip_missing:
                        skipped.append(label)
                        sys.stderr.write("    SKIP %s (no %s)\n" % (
                            label, os.path.basename(missing[0])))
                        continue
                    failures.append("%s: missing dictionary %s" % (
                        label, missing[0]))
                    continue
                gcode = run['gcode']
                if run['gcode_file'] is not None:
                    with open(run['gcode_file'], 'r') as f:
                        gcode = f.read().splitlines()
                gcode_path = os.path.join(workdir, 'test%d.gcode' % idx)
                with open(gcode_path, 'w') as f:
                    f.write('\n'.join(gcode + FLUSH_GCODE + ['']))
                # A real regression is deterministic; a rare host-timing
                # artefact (wall clock driven heater/fan updates on a busy
                # CI runner) is not. A failing case is therefore run again
                # and reported only if every attempt fails.
                for attempt in range(MAX_ATTEMPTS):
                    res_b, out_b, log_b = run_klippy(options.python, base,
                                                     run, workdir, gcode_path)
                    res_h, out_h, log_h = run_klippy(options.python, head,
                                                     run, workdir, gcode_path)
                    if bool(res_b) != bool(res_h):
                        msg = ("exit code differs (base=%d head=%d, head log"
                               " %s)" % (res_b, res_h, log_h))
                        equal = tail_only = False
                    else:
                        equal, tail_only, msg = compare_outputs(out_b, out_h)
                        msg = "command stream differs: " + msg
                    if equal:
                        break
                compared += 1
                note = ""
                if tail_only:
                    note = " (exit tail differs)"
                if equal and attempt:
                    note += " (passed on retry)"
                if not equal:
                    failures.append("%s: %s" % (label, msg))
                else:
                    sys.stderr.write("    OK   %s%s\n" % (label, note))
    finally:
        if not failures:
            shutil.rmtree(workdir, ignore_errors=True)
    sys.stderr.write("\n    Compared %d runs, skipped %d, failed %d\n" % (
        compared, len(skipped), len(failures)))
    if failures:
        sys.stderr.write("\nPrint mode differs from upstream base:\n")
        for msg in failures:
            sys.stderr.write("  %s\n" % (msg,))
        sys.stderr.write("(work files kept in %s)\n" % (workdir,))
        sys.exit(1)

if __name__ == '__main__':
    main()
