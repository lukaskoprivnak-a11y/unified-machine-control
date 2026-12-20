# Tests of the board firmware identity (fwid.py)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..',
                                'link', 'studio'))
import fwid  # noqa: E402


def git(repo, *a):
    subprocess.run(['git', '-C', repo, '-c', 'user.name=t',
                    '-c', 'user.email=t@t'] + list(a), check=True,
                   capture_output=True)


class FwidTest(unittest.TestCase):
    def test_needs_only_when_src_changes(self):
        with tempfile.TemporaryDirectory() as d:
            git(d, 'init', '-q')
            for sub in ('src', 'lib', 'docs'):
                os.makedirs(os.path.join(d, sub))
                open(os.path.join(d, sub, 'f'), 'w').write('1')
            git(d, 'add', '.')
            git(d, 'commit', '-qm', 'a')
            rec = os.path.join(d, 'rec', 'fw.json')
            self.assertIsNone(fwid.firmware_state(d, rec)['needs'])
            fwid.write_record(rec, d, 'v1')
            self.assertFalse(fwid.firmware_state(d, rec)['needs'])
            open(os.path.join(d, 'docs', 'f'), 'w').write('2')
            git(d, 'commit', '-qam', 'docs')
            self.assertFalse(fwid.firmware_state(d, rec)['needs'])
            open(os.path.join(d, 'src', 'f'), 'w').write('2')
            git(d, 'commit', '-qam', 'src')
            self.assertTrue(fwid.firmware_state(d, rec)['needs'])

    def test_unknown_repo(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(fwid.src_hash(d), '')


if __name__ == '__main__':
    unittest.main()
