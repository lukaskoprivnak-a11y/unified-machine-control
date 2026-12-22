# Runs the sandbox test of the installer's update mode (no sudo password)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os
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


if __name__ == '__main__':
    unittest.main()
