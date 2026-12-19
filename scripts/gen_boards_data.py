#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Generate the board catalogue of Unimo Studio from config/generic-*.cfg
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Reads the printer.cfg samples shipped with Unimo Core and writes
# studio/app/data/boards-core.json: for every board with an STM32,
# RP2040 or LPC176x chip its name, chip family, MCU (when the comment
# says it) and the ports found in the sample (stepper slots with
# step/dir/enable and driver type, endstop and output pins). Curated
# data (detailed port maps, FluidNC boards) lives in boards-curated.json
# and overrides these entries by id. Run it again after a merge from
# upstream: python3 scripts/gen_boards_data.py
import configparser
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAMILIES = [('stm32', 'stm32'), ('rp2040', 'rp2040'), ('lpc176', 'lpc176x'),
            ('lpc1768', 'lpc176x'), ('lpc1769', 'lpc176x')]
DRIVERS = re.compile(r'^(tmc\d+)\s+(\w+)$')


def family_of(text):
    low = text.lower()
    for key, fam in FAMILIES:
        if key in low:
            return fam
    return None


def mcu_of(text):
    m = re.search(r'(STM32[A-Z]\d+[A-Z]?\d*|RP2040|LPC17\d\d)', text, re.I)
    return m.group(1).upper() if m else ''


def pretty(fname):
    s = re.sub(r'^generic-|\.cfg$', '', fname)
    s = s.replace('bigtreetech', 'BTT').replace('-', ' ')
    return re.sub(r'\bv(\d)', r'v\1', s).strip()


KEYS = ('step_pin', 'dir_pin', 'enable_pin', 'endstop_pin', 'uart_pin',
        'cs_pin')


def uncomment_spare(text):
    # The samples keep the spare driver slots commented out ("#[extruder1]",
    # "#step_pin: PG15"). Those slots exist on the board, so uncomment the
    # blocks of the known section kinds and the pin keys in them.
    out, inside, spare = [], False, 0
    for line in text.split('\n'):
        m = re.match(
            r'^#\s*\[((?:stepper|extruder|tmc\d+)\S*(?:\s+\S+)?)\]\s*$',
            line)
        if m:
            name = m.group(1)
            if name in ('stepper_', 'stepper'):
                spare += 1
                name = 'stepper_spare%d' % spare
            out.append('[' + name + ']')
            inside = True
            continue
        if inside:
            k = re.match(r'^#\s*(\w+):\s*(.*)$', line)
            if k and k.group(1) in KEYS:
                out.append(k.group(1) + ': ' + k.group(2))
                continue
            if not line.startswith('#') or not line.strip('#').strip():
                inside = line.startswith('#')
        out.append(line)
    return '\n'.join(out)


def parse(path):
    text = open(path, encoding='utf-8', errors='replace').read()
    text = uncomment_spare(text)
    cp = configparser.RawConfigParser(strict=False,
                                      inline_comment_prefixes=('#',))
    cp.optionxform = str
    try:
        cp.read_string(text)
    except configparser.Error:
        return None
    fam = family_of(text)
    if not fam:
        return None
    drivers = {}
    for sec in cp.sections():
        m = DRIVERS.match(sec)
        if m:
            drivers[m.group(2)] = (m.group(1), cp[sec])
    slots, inputs, outputs = [], [], []
    for sec in cp.sections():
        s = cp[sec]
        base = sec.split()[0]
        if 'step_pin' in s and 'dir_pin' in s:
            drv = drivers.get(sec)
            slot = {'id': sec, 'step': s['step_pin'].strip(),
                    'dir': s['dir_pin'].strip(),
                    'enable': (s.get('enable_pin') or '').strip()}
            if drv:
                slot['driver'] = drv[0]
                for k in ('uart_pin', 'cs_pin'):
                    if k in drv[1]:
                        slot[k] = drv[1][k].strip()
            slots.append(slot)
        if base.startswith('stepper_') and 'endstop_pin' in s:
            inputs.append({'id': sec + ' endstop',
                           'pin': s['endstop_pin'].strip()})
        for k in ('heater_pin', 'pin'):
            if k in s and base in ('heater_bed', 'extruder', 'fan',
                                   'heater_fan', 'controller_fan',
                                   'output_pin'):
                outputs.append({'id': sec, 'pin': s[k].strip()})
    if not slots:
        return None
    return {'family': fam, 'mcu': mcu_of(text[:900]), 'slots': slots,
            'inputs': inputs, 'outputs': outputs}


def main():
    out = {}
    pattern = os.path.join(ROOT, 'config', 'generic-*.cfg')
    for path in sorted(glob.glob(pattern)):
        fname = os.path.basename(path)
        info = parse(path)
        if not info:
            continue
        bid = re.sub(r'^generic-|\.cfg$', '', fname)
        bid = bid.replace('-', '_').replace('.', '_')
        info.update(name=pretty(fname), file=fname, backend='core')
        out[bid] = info
    dest = os.path.join(ROOT, 'studio', 'app', 'data', 'boards-core.json')
    with open(dest, 'w') as f:
        json.dump(out, f, indent=1, sort_keys=True)
        f.write('\n')
    fams = {}
    for b in out.values():
        fams[b['family']] = fams.get(b['family'], 0) + 1
    print(len(out), 'boards', fams, file=sys.stderr)


if __name__ == '__main__':
    main()
