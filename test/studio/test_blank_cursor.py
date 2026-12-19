# -*- coding: utf-8 -*-
# Test of the invisible cursor theme generator
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os
import struct
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(__file__), '..', '..', 'scripts',
                      'make-blank-cursor.py')


class BlankCursorTest(unittest.TestCase):
    def test_theme_files(self):
        with tempfile.TemporaryDirectory() as d:
            root = os.path.join(d, 'unimo-blank')
            subprocess.check_call([sys.executable, SCRIPT, root])
            path = os.path.join(root, 'cursors', 'left_ptr')
            data = open(path, 'rb').read()
            magic, hsize, ver, ntoc = struct.unpack('<4sIII', data[:16])
            self.assertEqual((magic, hsize, ntoc), (b'Xcur', 16, 5))
            for i in range(ntoc):
                typ, size, pos = struct.unpack(
                    '<III', data[16 + 12 * i:28 + 12 * i])
                chunk = struct.unpack('<9I', data[pos:pos + 36])
                self.assertEqual(chunk[2], size)
                self.assertEqual(chunk[4:6], (1, 1))        # 1x1 image
                self.assertEqual(struct.unpack('<I', data[pos + 36:pos + 40])
                                 [0] >> 24, 0)             # transparent
            self.assertTrue(os.path.islink(
                os.path.join(root, 'cursors', 'default')))
            self.assertTrue(os.path.exists(os.path.join(root, 'index.theme')))


if __name__ == '__main__':
    unittest.main()
