# -*- coding: utf-8 -*-
# Every command Unimo runs through sudo without a password must be word
# for word in the sudo rule and known to the root helper. A simulated
# machine never calls sudo, so only this test sees a wrong name.
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import glob
import os
import re
import subprocess
import tempfile
import unittest

from test_power import P

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')


def read(*path):
    with open(os.path.join(ROOT, *path), encoding='utf-8') as f:
        return f.read()


def sudoers():
    """The rule as install-root-helper.sh writes it: its own loop, run."""
    src = read('scripts', 'install-root-helper.sh')
    m = re.search(r'^\{\n.*?^\} > "\$\{TMP\}"', src, re.S | re.M)
    out = subprocess.run(
        ['bash', '-euc', 'UN=tester; H=/helper\n'
         + m.group(0).replace(' > "${TMP}"', '')],
        capture_output=True, text=True, check=True).stdout
    rule = [x for x in out.splitlines() if not x.startswith('#')]
    assert len(rule) == 1, rule
    head, _, cmds = rule[0].partition('NOPASSWD: ')
    assert head == 'tester ALL=(root) ', head
    return {c.strip()[len('/helper '):] for c in cmds.split(',')}


def used():
    """(file, command) of every call of the helper in the sources."""
    res = [('studio_power.py', c) for c in P.HELPER_COMMANDS.values()]
    call = re.compile(r"\['sudo',(.*?)\]", re.S)
    for path in sorted(glob.glob(os.path.join(ROOT, 'link', '**', '*.py'),
                                 recursive=True)):
        name = os.path.basename(path)
        for m in call.finditer(read(os.path.relpath(path, ROOT))):
            args = [a.strip() for a in m.group(1).split(',')]
            args = [a for a in args if a not in ("'-n'", "'-l'")]
            assert args[0] == 'self.helper', (name, args)
            words = args[1:]
            if name == 'studio_power.py' and words in (
                    ['HELPER_COMMANDS[action'], ['cmd']):
                continue                  # the table above
            res.append((name, ' '.join(w.strip("'") for w in words)))
    for name in ('install-unimo.sh', 'unimo-update.sh'):
        src = read('scripts', name)
        for m in re.finditer(
                r'^\s*(?:.*\|\| )?(?:soft_)?root_step "[^"]*" ([a-z -]+)$',
                src, re.M):
            res.append((name, m.group(1).strip()))
        for m in re.finditer(r'sudo -n "\$\{HELPER\}" ([a-z][a-z -]*)', src):
            res.append((name, m.group(1).strip()))
    return res


class SudoCommands(unittest.TestCase):
    def test_all_calls_found(self):
        # The search above still sees the calls it was written for
        self.assertEqual(sorted(set(used())), sorted({
            ('studio_power.py', 'poweroff'), ('studio_power.py', 'reboot'),
            ('unimo_update.py', 'check'),
            ('install-unimo.sh', 'apt-install-base'),
            ('install-unimo.sh', 'enable-services'),
            ('install-unimo.sh', 'restart core'),
            ('install-unimo.sh', 'restart web'),
            ('install-unimo.sh', 'restart kiosk'),
            ('unimo-update.sh', 'check'),
            ('unimo-update.sh', 'restart link')}))
        # ... and no root step is written in a way it does not match
        for name in ('install-unimo.sh', 'unimo-update.sh'):
            src = read('scripts', name)
            n = len(re.findall(r'root_step "', src)) + len(re.findall(
                r'sudo -n "\$\{HELPER\}" (?!"\$@")', src))
            self.assertEqual(n, sum(1 for f, _ in used() if f == name), name)

    def test_in_sudo_rule(self):
        rule = sudoers()
        for name, cmd in used():
            self.assertIn(cmd, rule, name)

    def test_nothing_more_in_sudo_rule(self):
        self.assertEqual(sudoers(), {cmd for _, cmd in used()})

    def test_helper_accepts(self):
        # The real helper with stubs of the programs it starts
        src = read('scripts', 'unimo-root-helper')
        with tempfile.TemporaryDirectory() as d:
            for prog in ('systemctl', 'systemd-run', 'apt-get', 'dpkg'):
                with open(os.path.join(d, prog), 'w') as f:
                    f.write('#!/bin/sh\necho "RUN %s $*"\n' % (prog,))
                os.chmod(os.path.join(d, prog), 0o755)
            with open(os.path.join(d, 'id'), 'w') as f:
                f.write('#!/bin/sh\necho 0\n')
            os.chmod(os.path.join(d, 'id'), 0o755)
            env = {'PATH': d + ':/usr/bin:/bin'}
            helper = os.path.join(d, 'helper')
            with open(helper, 'w', encoding='utf-8') as f:
                f.write(src)

            def run(cmd):
                return subprocess.run(['bash', helper] + cmd.split(),
                                      capture_output=True, text=True, env=env)
            for name, cmd in used():
                r = run(cmd)
                self.assertEqual(r.returncode, 0, (name, cmd, r.stderr))
            for cmd in ('poweroff', 'reboot'):
                self.assertIn('systemctl ' + cmd, run(cmd).stdout)
            self.assertNotEqual(run('shutdown').returncode, 0)


if __name__ == '__main__':
    unittest.main()
