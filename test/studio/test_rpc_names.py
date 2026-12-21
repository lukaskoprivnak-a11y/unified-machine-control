# -*- coding: utf-8 -*-
# JSON-RPC method names the web interface calls must exist
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# The API server names the JSON-RPC method of an endpoint with several
# request types get_<name> / post_<name> / delete_<name>; with a single
# type it is the plain name. A wrong name only shows at run time as
# "Method not found", so check the names used in studio/app/js against
# the registrations in link/components.
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
COMPONENTS = os.path.join(ROOT, 'link', 'components')
JS = os.path.join(ROOT, 'studio', 'app', 'js')


def rpc_names():
    names = set()
    tuple_re = re.compile(
        r"\(\s*'(\w+)',\s*((?:RequestType\.\w+\s*\|?\s*)+),")
    single_re = re.compile(
        r"register_endpoint\(\s*\w+\s*\+\s*'(\w+)',\s*"
        r"((?:RequestType\.\w+\s*\|?\s*)+),")
    for fn in os.listdir(COMPONENTS):
        if not fn.startswith('studio_') or not fn.endswith('.py'):
            continue
        comp = fn[:-3]
        with open(os.path.join(COMPONENTS, fn)) as f:
            text = f.read()
        for rx in (tuple_re, single_re):
            for name, types in rx.findall(text):
                kinds = re.findall(r'RequestType\.(\w+)', types)
                if len(kinds) == 1:
                    names.add('server.%s.%s' % (comp, name))
                else:
                    for k in kinds:
                        names.add('server.%s.%s_%s'
                                  % (comp, k.lower(), name))
    return names


def js_calls():
    calls = []
    rx = re.compile(r"'(server\.studio_\w+\.\w+)'")
    for fn in sorted(os.listdir(JS)):
        if fn.endswith('.js'):
            with open(os.path.join(JS, fn)) as f:
                for m in rx.finditer(f.read()):
                    calls.append((fn, m.group(1)))
    return calls


class RpcNames(unittest.TestCase):
    def test_known_names_found(self):
        names = rpc_names()
        self.assertIn('server.studio_access.post_users', names)
        self.assertIn('server.studio_access.login', names)
        self.assertIn('server.studio_access.post_settings', names)
        self.assertNotIn('server.studio_access.users', names)

    def test_web_interface_calls_exist(self):
        names = rpc_names()
        calls = js_calls()
        self.assertTrue(calls)
        for fn, name in calls:
            self.assertIn(name, names, '%s calls %s' % (fn, name))


if __name__ == '__main__':
    unittest.main()
