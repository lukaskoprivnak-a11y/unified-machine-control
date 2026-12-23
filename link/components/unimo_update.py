# -*- coding: utf-8 -*-
# Updates of Unimo from the interface (Core, Link and Studio together)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# A component for the API server (Moonraker, GNU GPLv3), installed as a
# symbolic link into moonraker/components by
# scripts/install-link-components.sh and enabled with an [unimo_update]
# section in moonraker.conf.
#
#   GET  /server/unimo_update/status     current version, releases that can
#                                        be installed, progress of a run
#                                        (?testing=true adds -rc versions,
#                                        ?refresh=true asks GitHub again)
#   POST /server/unimo_update/start      tag=<release>: update to it
#   POST /server/unimo_update/rollback   go back to the previous version
#
# The work is done by a runner script (default scripts/unimo-update.sh
# of the checkout) that prints "PROGRESS <percent> <text>" lines and keeps
# <data>/unimo_update/state.json. The runner is started detached, because
# it restarts this very server. Nothing here flashes a board or moves a
# machine; a run is refused while a job runs or an axis moves. With
# studio_access installed the POST calls need an administrator (they are
# not on its list of calls open to operators).
#
# Options of the section:
#   repo          GitHub repository (default of this project)
#   repo_path     checkout of Unimo (default: where this file lives)
#   runner        script that does the update (see above)
#   launcher      auto | setsid. The runner always starts detached (setsid)
#                 as the user of this service, never as root. auto: before
#                 an update it checks that the root helper
#                 (scripts/unimo-root-helper, sudo -n, no password) is
#                 installed; setsid: test instance without root steps.
#   helper        path of the root helper (default
#                 /usr/local/lib/unimo/unimo-root-helper)
#   data_path     folder of the state file (default: data path of the server)
from __future__ import annotations
import asyncio
import json
import os
import sys
import shutil
import subprocess
import time
import urllib.request
from typing import TYPE_CHECKING, Any, Dict, List, Optional, Tuple

from ..common import RequestType, WebRequest

_HERE = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), 'studio'))
from releases import (  # noqa: E402
    parse_version, release_tag, rollback_version,
    select_releases, versions_differ)
import fwid  # noqa: E402

if TYPE_CHECKING:
    from ..confighelper import ConfigHelper

PREFIX = '/server/unimo_update/'
DEFAULT_REPO = 'lukaskoprivnak-a11y/unified-machine-control'
CACHE_SECONDS = 300


class UnimoUpdate:
    def __init__(self, config: ConfigHelper) -> None:
        self.server = config.get_server()
        here = os.path.dirname(os.path.realpath(__file__))
        self.repo = config.get('repo', DEFAULT_REPO)
        self.repo_path = config.get('repo_path', os.path.dirname(
            os.path.dirname(here)))
        self.runner = config.get('runner', os.path.join(
            self.repo_path, 'scripts', 'unimo-update.sh'))
        self.launcher = config.get('launcher', 'auto')
        self.helper = config.get(
            'helper', '/usr/local/lib/unimo/unimo-root-helper')
        data = config.get('data_path', '')
        if not data:
            try:
                data = self.server.get_app_args().get('data_path', '')
            except Exception:
                data = ''
        self.state_dir = os.path.join(data or os.path.expanduser(
            '~/printer_data'), 'unimo_update')
        self.cache: Tuple[float, List[Dict[str, Any]]] = (0., [])
        # What this process runs: the checkout can be newer already
        self.loaded = self.current_version()
        for ep, rtype, cb in [
                ('status', RequestType.GET, self._handle_status),
                ('start', RequestType.POST, self._handle_start),
                ('rollback', RequestType.POST, self._handle_rollback),
                ('dismiss', RequestType.POST, self._handle_dismiss)]:
            self.server.register_endpoint(PREFIX + ep, rtype, cb)

    # ------------------------------------------------------------ state
    def _state_path(self) -> str:
        return os.path.join(self.state_dir, 'state.json')

    def _read_state(self) -> Dict[str, Any]:
        try:
            with open(self._state_path(), encoding='utf-8') as f:
                st = json.load(f)
        except (OSError, ValueError):
            return {'state': 'idle'}
        if st.get('state') == 'running' and not self._alive(st.get('pid')):
            # The runner died without writing a result
            if time.time() - st.get('updated', 0) > 120:
                st.update(state='failed', message=(
                    'Aktualizácia sa prerušila || Update interrupted'))
        return st

    @staticmethod
    def _alive(pid: Any) -> bool:
        try:
            if int(pid) <= 0:       # the runner has not reported yet
                return False
            os.kill(int(pid), 0)
            return True
        except (TypeError, ValueError, ProcessLookupError):
            return False
        except PermissionError:
            return True

    def _write_state(self, **kw: Any) -> None:
        os.makedirs(self.state_dir, exist_ok=True)
        st = self._read_state()
        st.update(kw, updated=time.time())
        tmp = self._state_path() + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(st, f)
        os.replace(tmp, self._state_path())

    def current_version(self) -> str:
        try:
            out = subprocess.run(
                ['git', '-C', self.repo_path, 'describe', '--tags',
                 '--always'], capture_output=True, text=True, timeout=10)
            return out.stdout.strip()
        except (OSError, subprocess.SubprocessError):
            return ''

    # --------------------------------------------------------- releases
    def _fetch_releases(self) -> List[Dict[str, Any]]:
        req = urllib.request.Request(
            'https://api.github.com/repos/%s/releases?per_page=30'
            % (self.repo,), headers={
                'Accept': 'application/vnd.github+json',
                'User-Agent': 'unimo-update'})
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read().decode('utf-8'))

    async def _releases(self, refresh: bool) -> List[Dict[str, Any]]:
        when, data = self.cache
        if refresh or not data or time.time() - when > CACHE_SECONDS:
            loop = asyncio.get_running_loop()
            data = await loop.run_in_executor(None, self._fetch_releases)
            self.cache = (time.time(), data)
        return data

    # ---------------------------------------------------------- guards
    async def _busy_reason(self) -> str:
        # Print job or a moving axis: no update (the server restarts)
        power = self.server.lookup_component('studio_power', None)
        if power is not None:
            return await power.busy() or ''
        try:
            kapis = self.server.lookup_component('klippy_apis')
            res = await kapis.query_objects(
                {'print_stats': None, 'motion_report': None}, {})
        except Exception:
            return ''      # the core is down: nothing is moving
        ps = (res.get('print_stats') or {}).get('state')
        if ps in ('printing', 'paused'):
            return 'beží úloha || a job is running'
        mr = res.get('motion_report') or {}
        vel = mr.get('live_velocity') or 0
        if vel and abs(vel) > 0.01:
            return 'stroj sa hýbe || the machine is moving'
        return ''

    # --------------------------------------------------------- handlers
    async def _handle_status(self, web_request: WebRequest
                             ) -> Dict[str, Any]:
        testing = web_request.get_boolean('testing', False)
        refresh = web_request.get_boolean('refresh', False)
        # quick: do not ask GitHub, the caller only needs the state of a
        # run (after a lost connection, while an update runs)
        quick = web_request.get_boolean('quick', False)
        current = self.current_version()
        error = ''
        releases: List[Dict[str, Any]] = []
        try:
            known = self.cache[1] if quick else await self._releases(refresh)
            releases = select_releases(known, current, testing)
        except Exception as e:
            error = 'GitHub: %s' % (e,)
        st = self._read_state()
        st = self._fix_stale(st)
        st, prev = self._normalize(st, current)
        return {'current': current, 'available': releases, 'error': error,
                'checked': bool(self.cache[0]) and not error,
                'loaded': self.loaded, 'core': self._core_version(),
                'run': st, 'previous': prev,
                'busy': await self._busy_reason(),
                'firmware': fwid.firmware_state(self.repo_path, os.path.join(
                    os.path.dirname(self.state_dir), 'unimo_firmware.json')),
                'helper': await asyncio.get_running_loop().run_in_executor(
                    None, self._helper_state)}

    def _head_mtime(self) -> float:
        try:
            return os.path.getmtime(os.path.join(self.repo_path, '.git',
                                                 'HEAD'))
        except OSError:
            return 0.

    def _core_version(self) -> str:
        """Version of the running core, '' when it is not connected."""
        try:
            info = self.server.lookup_component('klippy_connection').klippy_info
            return str(info.get('software_version') or '')
        except Exception:
            return ''

    def start_problem(self) -> str:
        """Why no program may be started: an update runs, or the parts of
        Unimo come from different releases."""
        if self._fix_stale(self._read_state()).get('state') == 'running':
            return ('Program sa nedá spustiť: práve beží aktualizácia. || '
                    'The program cannot be started: an update is running.')
        core = self._core_version()
        disk = self.current_version()
        if not versions_differ(core, self.loaded, disk):
            return ''
        what = 'Core %s, Link %s' % (release_tag(core) or '?',
                                     release_tag(self.loaded) or '?')
        return ('ŠTART je zablokovaný, časti Unima majú rôzne verzie '
                '(%s, nainštalované %s). Dokonči aktualizáciu v Nastavenie '
                '→ Aktualizácie. || START is blocked, the parts of Unimo '
                'have different versions (%s, installed %s). Finish the '
                'update in Settings → Updates.'
                % (what, release_tag(disk) or '?', what,
                   release_tag(disk) or '?'))

    def _reflog_prev(self, current: str) -> str:
        """Stable version used before the current one, from the checkout
        history (a manual install changes the checkout without the
        updater)."""
        try:
            out = subprocess.run(
                ['git', '-C', self.repo_path, 'reflog', 'show',
                 '--format=%gs', '-n', '200', 'HEAD'],
                capture_output=True, text=True, timeout=10).stdout
        except (OSError, subprocess.SubprocessError):
            return ''
        pre = 'checkout: moving from '
        seen: List[str] = []       # newest first; a tag or a commit id
        for line in out.splitlines():
            if line.strip().startswith(pre):
                a, _, b = line.strip()[len(pre):].partition(' to ')
                seen += [b, a]
        return rollback_version(seen, current)

    def _normalize(self, st: Dict[str, Any], current: str
                   ) -> Tuple[Dict[str, Any], str]:
        """An old error or result must not outlive a later install (also a
        manual one); the previous version follows the real history."""
        fin = float(st.get('finished') or 0)
        if st.get('state') in ('failed', 'done') and (
                self._head_mtime() > fin + 2 or (
                    st.get('state') == 'done' and st.get('kind') == 'update'
                    and st.get('tag') and st.get('tag') != current)):
            self._write_state(state='idle', message='')
            st = self._read_state()
        prev = st.get('prev', '')
        pf = st.get('prev_for')
        if pf is None and st.get('tag') == current:
            pf = current            # state of an older runner: trust it
        if pf != current:
            prev = self._reflog_prev(current)
        elif prev:
            # never an old test version: the last stable one instead
            prev = (rollback_version([prev], current)
                    or self._reflog_prev(current))
        return st, prev

    def _fix_stale(self, st: Dict[str, Any]) -> Dict[str, Any]:
        """A run whose process is gone (the server was restarted under it)
        must not stay 'running' for ever."""
        pid = int(st.get('pid') or 0)
        if (st.get('state') == 'running' and pid > 0
                and not os.path.exists('/proc/%d' % (pid,))
                and time.time() - float(st.get('updated') or 0) > 20):
            self._write_state(state='failed', message=(
                'Aktualizácia sa prerušila (proces skončil). Skontroluj '
                'update.log; použi Vrátiť na predošlú verziu. || The update '
                'was interrupted (process gone), see update.log.'))
            return self._read_state()
        return st

    def _helper_state(self) -> Dict[str, Any]:
        """Is the root helper installed and allowed without a password?"""
        if self.launcher == 'setsid':
            return {'ok': True, 'message': ''}
        fix = ('cd %s && ./scripts/install-unimo.sh --no-kiosk'
               % (self.repo_path,))
        if not os.path.isfile(self.helper):
            return {'ok': False, 'fix': fix, 'message':
                    'missing'}
        try:
            r = subprocess.run(['sudo', '-n', self.helper, 'check'],
                               capture_output=True, timeout=10, text=True)
        except Exception as e:
            return {'ok': False, 'fix': fix, 'message': str(e)}
        if r.returncode != 0:
            return {'ok': False, 'fix': fix, 'message': 'denied'}
        return {'ok': True, 'message': ''}

    def _launch(self, args: List[str]) -> None:
        if not os.path.isfile(self.runner):
            raise self.server.error('Runner not found: %s' % (self.runner,),
                                    500)
        os.makedirs(self.state_dir, exist_ok=True)
        log = os.path.join(self.state_dir, 'update.log')
        hs = self._helper_state()
        if not hs['ok']:
            raise RuntimeError(
                'Chýba pomocník na root kroky alebo sudo pýta heslo. '
                'Spusti raz na stroji (vypýta heslo a pomocníka '
                'nainštaluje): %s || The root helper is missing or sudo '
                'wants a password. Run once on the machine: %s'
                % (hs['fix'], hs['fix']))
        env = dict(os.environ, UNIMO_UPDATE_STATE=self.state_dir,
                   UNIMO_UPDATE_REPO=self.repo_path)
        with open(log, 'ab') as lf:
            subprocess.Popen([self.runner] + args, stdout=lf, stderr=lf,
                             env=env, cwd=self.repo_path,
                             start_new_session=True)

    async def _start(self, args: List[str], tag: str, kind: str
                     ) -> Dict[str, Any]:
        st = self._read_state()
        if st.get('state') == 'running':
            raise self.server.error(
                'Aktualizácia už beží || An update is already running', 409)
        why = await self._busy_reason()
        if why:
            sk, _, en = why.partition(' || ')
            raise self.server.error(
                'Aktualizácia odmietnutá: %s || Update refused: %s'
                % (sk, en or sk), 409)
        # (the runner reads the version of a rollback from here)
        self._write_state(state='running', kind=kind, tag=tag, percent=0,
                          phase='start', message='', started=time.time(),
                          pid=0, prev=tag if kind == 'rollback'
                          else st.get('prev', ''))
        try:
            self._launch(args)
        except Exception as e:
            self._write_state(state='failed', message=str(e))
            msg = str(e)
            if ' || ' not in msg:
                msg = ('Aktualizáciu sa nepodarilo spustiť: %s || Cannot '
                       'start the update: %s' % (msg, msg))
            raise self.server.error(msg, 500)
        return {'started': True, 'tag': tag}

    async def _handle_start(self, web_request: WebRequest
                            ) -> Dict[str, Any]:
        tag = web_request.get_str('tag')
        if parse_version(tag) is None:
            raise self.server.error('Invalid version: %s' % (tag,), 400)
        return await self._start([tag], tag, 'update')

    async def _handle_dismiss(self, web_request: WebRequest
                              ) -> Dict[str, Any]:
        st = self._read_state()
        if st.get('state') in ('failed', 'done'):
            self._write_state(state='idle', message='')
        return {'dismissed': True}

    async def _handle_rollback(self, web_request: WebRequest
                               ) -> Dict[str, Any]:
        prev = self._normalize(self._read_state(), self.current_version())[1]
        if parse_version(prev) is None:
            raise self.server.error(
                'Nie je známa predošlá verzia || No previous version known',
                400)
        return await self._start(['--rollback'], prev, 'rollback')


def load_component(config: ConfigHelper) -> UnimoUpdate:
    return UnimoUpdate(config)
