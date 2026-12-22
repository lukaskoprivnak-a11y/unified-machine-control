# Runs the sandbox test of the installer's update mode (no sudo password)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os
import re
import shutil
import subprocess
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


class UpdateNoSudo(unittest.TestCase):
    @unittest.skipUnless(os.path.exists('/etc/debian_version')
                         and shutil.which('bash'), 'Debian only')
    def test_update_mode_without_sudo_password(self):
        r = subprocess.run(['bash', os.path.join(ROOT, 'test', 'update',
                                                 'update_nosudo_test.sh')],
                           capture_output=True, text=True, timeout=600)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-1000:])
        self.assertIn('ALL OK', r.stdout)

    @unittest.skipUnless(os.path.exists('/etc/debian_version')
                         and shutil.which('bash'), 'Debian only')
    def test_boot_splash_installer(self):
        r = subprocess.run(['bash', os.path.join(ROOT, 'test', 'update',
                                                 'plymouth_test.sh')],
                           capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-1000:])
        self.assertIn('ALL OK', r.stdout)

    @unittest.skipUnless(shutil.which('bash') and shutil.which('git'),
                         'needs bash and git')
    def test_rollback_undoes_only_the_last_migration(self):
        r = subprocess.run(['bash', os.path.join(ROOT, 'test', 'update',
                                                 'rollback_undo_test.sh')],
                           capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-1000:])
        self.assertIn('ALL OK', r.stdout)

    def phase(self, heading):
        r = subprocess.run(['bash', '-c', '. "$1"; phase_text "$2"', '-',
                            os.path.join(ROOT, 'scripts', 'update-phases.sh'),
                            heading], capture_output=True, text=True)
        return r.stdout.strip()

    @unittest.skipUnless(shutil.which('bash'), 'needs bash')
    def test_every_step_of_an_update_has_a_slovak_name(self):
        with open(os.path.join(ROOT, 'scripts', 'install-unimo.sh'),
                  encoding='utf-8') as f:
            heads = re.findall(r'^\s*say "([^"]+)"', f.read(), re.M)
        # steps of a manual installation only
        manual = ('CM4', 'Fixed address', 'Firmware for')
        heads = [h for h in heads if not h.startswith(manual)]
        self.assertGreater(len(heads), 9)
        for h in heads:
            sk, sep, en = self.phase(h).partition(' || ')
            self.assertTrue(sep and sk and en, h)
            self.assertNotIn('nginx', sk + en)
        self.assertEqual(self.phase('Web interface (nginx)'),
                         'Webové rozhranie || Web interface')


if __name__ == '__main__':
    unittest.main()
