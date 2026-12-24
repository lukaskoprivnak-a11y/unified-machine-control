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

    def test_numbering_x_y_z_rc(self):
        # rule since 0.7.1: vX.Y.Z-rc on the VM, X.Y.Z on the Raspberry
        c = releases.compare_versions
        self.assertGreater(c('v0.7.1-rc', 'v0.7.0-rc.3'), 0)
        self.assertGreater(c('v0.7.1-rc', 'v0.7.0'), 0)
        self.assertLess(c('v0.7.1-rc', 'v0.7.1'), 0)
        self.assertLess(c('v0.7.1-rc', 'v0.7.2-rc'), 0)
        self.assertLess(c('v0.7.2-rc', 'v0.7.2'), 0)
        rel = [{'tag_name': 'v0.7.0', 'body': ''},
               {'tag_name': 'v0.7.1-rc', 'prerelease': True, 'body': ''},
               {'tag_name': 'v0.7.2-rc', 'prerelease': True, 'body': ''}]
        self.assertEqual(releases.select_releases(rel, 'v0.6.0', False)[0]
                         ['tag'], 'v0.7.0')
        self.assertEqual([r['tag'] for r in releases.select_releases(
            rel, 'v0.6.0', True)], ['v0.7.2-rc', 'v0.7.1-rc', 'v0.7.0'])
        self.assertEqual(releases.select_releases(
            rel[1:], 'v0.7.0', False), [])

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


    def test_release_of_a_version_text(self):
        r = releases.release_tag
        self.assertEqual(r('v0.5.0'), 'v0.5.0')
        self.assertEqual(r('v0.5.0-0-g386b31788'), 'v0.5.0')
        self.assertEqual(r('v0.6.0-rc.10-3-g386b317-dirty'), 'v0.6.0-rc.10')
        self.assertEqual(r('v0.5.0-dirty'), 'v0.5.0')
        for t in ('', '?', '386b317', 'fluidnc-bridge 0.1', None):
            self.assertEqual(r(t), '')

    def test_parts_of_different_releases(self):
        d = releases.versions_differ
        self.assertFalse(d('v0.5.0-0-g386b31788', 'v0.5.0', 'v0.5.0'))
        self.assertTrue(d('v0.4.0-0-g386b31788', 'v0.5.0', 'v0.5.0'))
        self.assertTrue(d('v0.6.0-rc.1', 'v0.6.0'))
        # a part without a release says nothing
        self.assertFalse(d('fluidnc-bridge 0.1', 'v0.5.0', ''))

    def test_way_back_is_never_a_test_version(self):
        r = releases.rollback_version
        self.assertEqual(r(['v0.2.5-rc'], 'v0.5.0'), '')
        self.assertEqual(r(['v0.6.0-rc.1', '1a2b', 'v0.5.0', 'v0.4.0'],
                           'v0.6.0-rc.2'), 'v0.5.0')
        self.assertEqual(r(['v0.5.0', 'v0.6.0', 'v0.4.0'],
                           'v0.5.0-0-g386b317'), 'v0.4.0')


if __name__ == '__main__':
    unittest.main()
