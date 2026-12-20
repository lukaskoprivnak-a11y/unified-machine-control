# -*- coding: utf-8 -*-
# Tests of the version order and the release choice of the interface update
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(
    os.path.dirname(os.path.abspath(__file__)))), 'link', 'studio'))
import releases  # noqa: E402

REL = [
    {'tag_name': 'v0.3.1-rc.1', 'prerelease': True, 'body': 'rc'},
    {'tag_name': 'v0.3.0', 'body': 'old'},
    {'tag_name': 'v0.3.1', 'body': 'new'},
    {'tag_name': 'v0.4.0-rc.2', 'prerelease': True, 'body': 'rc2'},
    {'tag_name': 'v0.4.0-rc.10', 'prerelease': True, 'body': 'rc10'},
    {'tag_name': 'nightly', 'body': 'not a version'},
    {'tag_name': 'v0.9.9', 'draft': True},
]


class ReleaseTest(unittest.TestCase):
    def test_order(self):
        c = releases.compare_versions
        self.assertGreater(c('v0.3.1', 'v0.3.1-rc.1'), 0)
        self.assertLess(c('v0.3.0', 'v0.3.1-rc.1'), 0)
        self.assertLess(c('v0.4.0-rc.2', 'v0.4.0-rc.10'), 0)
        self.assertEqual(c('v1.0.0', 'v1.0.0'), 0)
        self.assertIsNone(c('abc', 'v1.0.0'))

    def test_stable_only(self):
        tags = [r['tag'] for r in releases.select_releases(
            REL, 'v0.3.0', False)]
        self.assertEqual(tags, ['v0.3.1'])

    def test_with_testing_versions(self):
        tags = [r['tag'] for r in releases.select_releases(
            REL, 'v0.3.0', True)]
        self.assertEqual(tags, ['v0.4.0-rc.10', 'v0.4.0-rc.2', 'v0.3.1',
                                'v0.3.1-rc.1'])

    def test_nothing_newer(self):
        self.assertEqual(releases.select_releases(REL, 'v0.4.0-rc.10',
                                                  False), [])


if __name__ == '__main__':
    unittest.main()
