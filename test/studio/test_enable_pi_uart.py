# -*- coding: utf-8 -*-
# Test of scripts/enable-pi-uart.sh on temporary copies of the boot files
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os
import subprocess
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(__file__), '..', '..', 'scripts',
                      'enable-pi-uart.sh')


def run(boot, *args):
    env = dict(os.environ, BOOT_DIR=boot, SUDO='', SYSTEMCTL='true')
    return subprocess.run(['bash', SCRIPT] + list(args), env=env,
                          capture_output=True, text=True, check=True)


class EnablePiUartTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = self.tmp.name
        self.cfg = os.path.join(self.d, 'config.txt')
        self.cmd = os.path.join(self.d, 'cmdline.txt')
        with open(self.cfg, 'w') as f:
            f.write('dtparam=audio=on\n[all]\nenable_uart=0\n')
        with open(self.cmd, 'w') as f:
            f.write('console=serial0,115200 console=tty1 root=x rootwait\n')

    def tearDown(self):
        self.tmp.cleanup()

    def test_enable_and_undo(self):
        run(self.d)
        cfg = open(self.cfg).read().splitlines()
        self.assertIn('enable_uart=1', cfg)
        self.assertIn('dtoverlay=disable-bt', cfg)
        self.assertNotIn('enable_uart=0', cfg)
        self.assertEqual(open(self.cmd).read(),
                         'console=tty1 root=x rootwait\n')
        run(self.d)                       # again: nothing is added twice
        self.assertEqual(open(self.cfg).read().count('disable-bt'), 1)
        run(self.d, '--undo')
        self.assertIn('enable_uart=0', open(self.cfg).read())
        self.assertIn('console=serial0,115200', open(self.cmd).read())

    def test_dry_run_changes_nothing(self):
        before = (open(self.cfg).read(), open(self.cmd).read())
        run(self.d, '--dry-run')
        self.assertEqual(before, (open(self.cfg).read(),
                                  open(self.cmd).read()))
        self.assertFalse(os.path.exists(self.cfg + '.bak-unimo-uart'))


if __name__ == '__main__':
    unittest.main()
