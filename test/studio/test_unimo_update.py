# -*- coding: utf-8 -*-
# unimo_update: the way back, the state of a run and the version guard
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import asyncio
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import time
import types
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


def load():
    pkg = types.ModuleType('fakeup')
    pkg.__path__ = []
    comp = types.ModuleType('fakeup.components')
    comp.__path__ = []
    common = types.ModuleType('fakeup.common')
    common.RequestType = types.SimpleNamespace(GET=1, POST=2)
    common.WebRequest = object
    sys.modules.update({'fakeup': pkg, 'fakeup.components': comp,
                        'fakeup.common': common})
    spec = importlib.util.spec_from_file_location(
        'fakeup.components.unimo_update',
        os.path.join(ROOT, 'link', 'components', 'unimo_update.py'))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


U = load()


class Server:
    core = ''

    def error(self, msg, code=400):
        return RuntimeError(msg)

    def register_endpoint(self, *a):
        pass

    def get_app_args(self):
        return {}

    def lookup_component(self, name, *default):
        if name == 'klippy_connection' and self.core:
            return types.SimpleNamespace(
                klippy_info={'software_version': self.core})
        if default:
            return default[0]
        raise KeyError(name)


class Request:
    def __init__(self, **kw):
        self.kw = kw

    def get_boolean(self, name, default):
        return self.kw.get(name, default)


class UpdateTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
        self.repo = os.path.join(tmp.name, 'repo')
        self.git('init', '-q', self.repo, cwd=tmp.name)
        for tag in ('v0.2.5-rc', 'v0.4.0', 'v0.5.0', 'v0.6.0-rc.1',
                    'v0.6.0-rc.2'):
            self.git('commit', '-q', '--allow-empty', '-m', tag)
            self.git('tag', '-a', tag, '-m', tag)
        self.server = Server()

    def git(self, *args, **kw):
        env = dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull,
                   GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t',
                   GIT_COMMITTER_NAME='t', GIT_COMMITTER_EMAIL='t@t')
        subprocess.run(('git',) + args, check=True, env=env,
                       cwd=kw.get('cwd', self.repo), capture_output=True)

    def comp(self, *tags):
        for tag in tags:
            self.git('checkout', '-q', tag)
        opts = {'repo_path': self.repo, 'data_path': self.dir,
                'launcher': 'setsid'}
        return U.UnimoUpdate(types.SimpleNamespace(
            get_server=lambda: self.server,
            get=lambda k, d=None: opts.get(k, d)))

    def state(self, **kw):
        os.makedirs(os.path.join(self.dir, 'unimo_update'), exist_ok=True)
        with open(os.path.join(self.dir, 'unimo_update', 'state.json'),
                  'w') as f:
            json.dump(kw, f)

    def prev(self, c):
        return c._normalize(c._read_state(), c.current_version())[1]

    def test_old_test_version_is_not_offered(self):
        c = self.comp('v0.2.5-rc', 'v0.4.0')
        self.assertEqual(self.prev(c), '')
        c = self.comp('v0.5.0')
        self.assertEqual(self.prev(c), 'v0.4.0')

    def test_from_a_candidate_back_to_the_stable_release(self):
        c = self.comp('v0.4.0', 'v0.5.0', 'v0.6.0-rc.1', 'v0.6.0-rc.2')
        self.assertEqual(self.prev(c), 'v0.5.0')
        # the updater of an older version noted the candidate
        self.state(prev='v0.6.0-rc.1', prev_for='v0.6.0-rc.2')
        self.assertEqual(self.prev(c), 'v0.5.0')

    def test_no_way_back_right_after_a_rollback(self):
        c = self.comp('v0.4.0', 'v0.5.0', 'v0.4.0')
        self.state(prev='', prev_for='v0.4.0')
        self.assertEqual(self.prev(c), '')

    def test_runner_that_never_reported_is_a_failure(self):
        c = self.comp('v0.5.0')
        self.state(state='running', pid=0, updated=time.time())
        self.assertEqual(c._read_state()['state'], 'running')
        self.state(state='running', pid=0, updated=time.time() - 300)
        self.assertEqual(c._read_state()['state'], 'failed')

    def test_start_is_refused_with_different_versions(self):
        c = self.comp('v0.5.0')
        self.server.core = 'v0.5.0-0-g386b31788'
        self.assertEqual(c.start_problem(), '')
        self.server.core = 'v0.4.0-0-g386b31788'
        why = c.start_problem()
        self.assertIn('Core v0.4.0, Link v0.5.0', why)
        self.assertIn(' || START is blocked', why)
        # the checkout is newer than the running parts
        self.server.core = 'v0.5.0'
        self.git('checkout', '-q', 'v0.6.0-rc.1')
        self.assertIn('nainštalované v0.6.0-rc.1', c.start_problem())
        # the FluidNC bridge has a version of its own
        c = self.comp('v0.5.0')
        self.server.core = 'fluidnc-bridge 0.1'
        self.assertEqual(c.start_problem(), '')

    def test_start_is_refused_during_an_update(self):
        c = self.comp('v0.5.0')
        self.state(state='running', pid=os.getpid(), updated=time.time())
        self.assertIn('aktualizácia', c.start_problem())

    def test_quick_status_does_not_ask_github(self):
        c = self.comp('v0.5.0')

        def no():
            raise AssertionError('asked GitHub')
        c._fetch_releases = no
        r = asyncio.run(c._handle_status(Request(quick=True)))
        self.assertEqual((r['current'], r['loaded'], r['checked'],
                          r['error']), ('v0.5.0', 'v0.5.0', False, ''))


class OldEntryTest(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location(
            'drop_studio_updater',
            os.path.join(ROOT, 'scripts', 'drop-studio-updater.py'))
        self.mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.mod)

    def test_only_the_studio_entry_goes(self):
        text = ('[server]\nport: 7125\n\n' + self.mod.COMMENT
                + '\n[update_manager]\nenable_auto_refresh: False\n\n'
                '[update_manager unimo-studio]\ntype: web\nchannel: stable\n'
                'path: /home/x/unimo-studio\n\n# mine\n'
                '[update_manager mainsail]\ntype: web\n\n[unimo_update]\n')
        new = self.mod.drop_entry(text, 'unimo-studio')
        self.assertEqual(new, '[server]\nport: 7125\n\n[update_manager]\n'
                         'enable_auto_refresh: False\n\n# mine\n'
                         '[update_manager mainsail]\ntype: web\n\n'
                         '[unimo_update]\n')
        self.assertEqual(self.mod.drop_entry(new, 'unimo-studio'), new)

    def test_original_is_kept_once(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'moonraker.conf')
            with open(p, 'w') as f:
                f.write('[update_manager unimo-studio]\ntype: web\n')
            self.mod.main(p, 'unimo-studio')
            self.mod.main(p, 'unimo-studio')
            with open(p) as f:
                self.assertEqual(f.read(), '')
            with open(p + '.bak-updater') as f:
                self.assertIn('type: web', f.read())


if __name__ == '__main__':
    unittest.main()
