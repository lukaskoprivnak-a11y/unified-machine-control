# Test: the core still loads in Python 2 (tested on GitHub, not locally)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os, re, unittest

KLIPPY = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                      '..', '..', 'klippy')

class SourceEncoding(unittest.TestCase):
    def test_non_ascii_files_declare_the_encoding(self):
        # Python 2 refuses such a file without the declaration
        bad = []
        for folder, _, names in os.walk(KLIPPY):
            for name in names:
                if not name.endswith('.py'):
                    continue
                path = os.path.join(folder, name)
                with open(path, 'rb') as f:
                    data = f.read()
                head = b'\n'.join(data.split(b'\n')[:2])
                if (any(c > 127 for c in bytearray(data))
                        and not re.search(br'coding[:=]\s*utf-8', head)):
                    bad.append(os.path.relpath(path, KLIPPY))
        self.assertEqual(bad, [])

if __name__ == '__main__':
    unittest.main()
