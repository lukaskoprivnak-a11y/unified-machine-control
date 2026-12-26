# -*- coding: utf-8 -*-
# Roles of the web interface, enforced in the API server
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# A component for the API server (Moonraker, GNU GPLv3), installed as a
# symbolic link into moonraker/components by
# scripts/install-link-components.sh and enabled with a [studio_access]
# section in moonraker.conf.
#
# Two roles:
#   operator  run jobs (start, pause, stop), jog, zero, probe, sheet map,
#             load programs, select materials, feed override - everything
#             that does not change the machine setup.
#   admin     ("setter") additionally configuration, tool and material
#             tables, firmware, updates, backups, users and PINs.
# Users log in with a PIN. Without a login a connection may only watch
# the state, and stop: E-STOP, STOP, Pause (and the end of a jog) work
# always, on every device. Everything that moves the machine, fires the
# torch or decides what will be cut (start, resume, jog, homing, zero,
# touch, probing, console, program upload) needs a login.
# Switching the system off or restarting it also needs an idle machine.
# As long as no admin user exists the machine is in setup mode and every
# connection is an admin (first start, nothing to protect yet).
#
# The check is in the server, not only in the interface: every API call
# (websocket, HTTP, uploads, file deletes) is classified and calls that
# change the setup need an admin session. Reading is allowed, except the
# backups (they hold the work log). Programs uploaded without an admin
# session must not contain the G-code commands reserved for admins.
# A call this file does not know needs an admin. The restart of the core
# after an E-stop stays open for everybody. An admin session ends after
# admin_timeout seconds without activity only when configured (default
# 0 = never) and never while a job runs. The end of a session never
# touches a running job. A login of the Studio is "remembered": it
# survives a reload and a restart of the server until the user logs out.
# Logins, logouts, refused calls and every change made by an admin go to an audit log (who, when, what).
#
# This is an access control of the interface, not a safety function: the
# E-stop and all safety circuits are hardware.
#
# [studio_access]
# admin_timeout: 0            # seconds of inactivity until logout, 0 = never
# admin_gcode: ...            # G-code commands only for admins (list)
from __future__ import annotations
import hashlib
import hmac
import json
import logging
import math
import os
import re
import secrets
import time
from typing import TYPE_CHECKING, Any, Dict, List, Optional, Set, Tuple

from ..common import APIDefinition, RequestType, WebRequest

if TYPE_CHECKING:
    from ..confighelper import ConfigHelper

NAMESPACE = 'studio_access'
OWN_PREFIX = '/server/studio_access/'
ROLES = ('operator', 'admin')
PIN_RE = re.compile(r'^\d{4,8}$')
PASSWORD_RE = re.compile(r'^\d{8,12}$')
PBKDF2_ROUNDS = 100000
AUDIT_MAX = 500
FAIL_LIMIT = 5             # failed logins of one address ...
FAIL_LIMIT_ALL = 20        # ... or of all together (an address can be made up)
FAIL_LOCK = 30.            # then wait this long, twice as long next time
FAIL_LOCK_MAX = 300.
FAIL_FORGET = 900.         # without another wrong PIN
EXPIRE_POLL = 5.

DEFAULT_ADMIN_GCODE = [
    'SAVE_CONFIG', 'SAVE_VARIABLE', 'CNC_TOOL_SET', 'CNC_TOOL_DELETE',
    'SET_KINEMATIC_POSITION', 'FORCE_MOVE', 'RUN_SHELL_COMMAND',
    'CNC_HORIZON', 'SET_TMC_CURRENT', 'SET_TMC_FIELD', 'FIRMWARE_UPDATE',
    'FLUIDNC_RAW', 'CNC_AXIS_GEOMETRY', 'CNC_AXIS_SAVE']

# What works without a login besides plain reads: stopping and watching
OPEN_CALLS = {
    '/printer/emergency_stop', '/printer/print/pause',
    '/printer/print/cancel', '/printer/pause_resume/pause',
    '/printer/pause_resume/cancel', '/printer/cnc/hold',
    '/printer/cnc/stop', '/printer/cnc/jog_stop', '/printer/cnc/axis_stop',
    # getting the core back after an E-stop (nothing moves by itself)
    '/printer/restart', '/printer/firmware_restart',
    '/printer/objects/subscribe', '/printer/objects/query',
    '/printer/objects/list', '/printer/info', '/printer/gcode/help',
    '/printer/query_endstops/status', '/printer/fluidnc/info',
    '/server/connection/identify', '/server/websocket/id',
    OWN_PREFIX + 'login', OWN_PREFIX + 'resume', OWN_PREFIX + 'logout',
    OWN_PREFIX + 'touch', OWN_PREFIX + 'status',
}
# The same as G-code; the bare word, alone on its line
OPEN_GCODE = {'M112', 'CNC_HOLD', 'CNC_STOP', 'CNC_JOG_STOP', 'PAUSE',
              'CANCEL_PRINT'}
# Calls that change something and are open to operators. Everything else
# that is not a plain read (GET) needs an admin.
OPERATOR_CALLS = {
    '/server/files/metascan', '/server/job_queue/job',
    '/server/job_queue/start', '/server/job_queue/pause',
    '/server/job_queue/jump',
    '/server/studio_power/action',
    OWN_PREFIX + 'mode',
    # resume of an interrupted job (the machine is started by the operator)
    '/server/studio_resume/state', '/server/studio_resume/prepare',
    '/server/studio_resume/clear', '/server/studio_resume/trust',
    # work log: recording hints, notes and "replaced" (deleting records,
    # the limits and the backup stay admin only)
    '/server/studio_history/prepare', '/server/studio_history/update',
    '/server/studio_history/consumables',
}
# Refused while a job runs or the machine moves, whoever asks (the
# studio_power component knows the state of the machine and checks its
# own action itself)
IDLE_CALLS = ('/machine/reboot', '/machine/shutdown',
              '/machine/services/stop', '/machine/services/restart',
              '/server/studio_setup/fw_flash')
# Starts of a program: refused while an update runs or the parts of the
# system come from different releases (the unimo_update component knows)
START_CALLS = ('/printer/print/start', '/server/job_queue/start')
# Calls of operators that go to the change log
LOGGED_CALLS = ('/server/studio_power/action',)
# Folder in the config root with the backups (work log, settings)
BACKUP_DIR = 'unimo_backups'
TOKEN_HEADER = 'X-Studio-Token'
# Reads that would hand out a way around the roles
ADMIN_READS = ('/access/api_key', '/access/oneshot_token',
               '/access/users/list', '/server/studio_access/users',
               '/server/studio_access/audit')
# Everything below these paths needs an admin (FluidNC bridge config,
# restart of the board, connection of the bridge, setup wizard scans)
ADMIN_PREFIXES = ('/printer/fluidnc/config', '/printer/fluidnc/restart_board',
                  '/printer/fluidnc/setup', '/server/studio_setup/',
                  '/server/studio_machine/',
                  '/server/studio_history/cost_')
# Rates and margins of the price calculation: reading them is refused to
# operators as well, but it is not a change worth a line in the audit log
COST_PREFIX = '/server/studio_history/cost_'
# Database namespaces only admins may change (others: interface data)
PROTECTED_NAMESPACES = ('unimo_studio', 'moonraker', 'update_manager',
                        'database', NAMESPACE)

# Work modes (Studio: Sheet / Profile). A program carries its type in a
# comment of its first lines, "(unimo-type: profile)"; a program without it
# is a sheet program (every program made before 0.7.0).
MODES = ('sheet', 'profile')
TYPE_RE = re.compile(r'^\s*[;(]\s*unimo-type\s*[:=]\s*(sheet|profile)\b',
                     re.IGNORECASE | re.MULTILINE)
TYPE_HEAD = 8192
FILENAME_RE = re.compile(r'\bFILENAME\s*=\s*("[^"]*"|\S+)', re.IGNORECASE)
MODE_NOTIFY = 'studio_access:studio_mode_changed'


# A profile program (Studio 0.8.0) starts with "; UNIMO-PROFILE {json}":
# type, kind, dimensions, stage, "dry" (run without the torch)
PROFILE_RE = re.compile(r'^\s*;\s*UNIMO-PROFILE\s+(\{.*\})\s*$',
                        re.MULTILINE)
TORCH_RE = re.compile(r'^\s*M0*[3-5]\b', re.IGNORECASE | re.MULTILINE)


def profile_header(path: str) -> Optional[Dict[str, Any]]:
    """The header of a profile program, or None."""
    try:
        with open(path, encoding='utf-8', errors='replace',
                  newline='\n') as f:
            head = f.read(TYPE_HEAD)
    except OSError:
        return None
    m = PROFILE_RE.search(head)
    if not m:
        return None
    try:
        data = json.loads(m.group(1))
    except ValueError:
        return None
    if isinstance(data, dict) and data.get('type') == 'profile':
        return data
    return None


def program_torch(path: str) -> bool:
    """True when the program has a torch command (M3, M4, M5)."""
    try:
        with open(path, encoding='utf-8', errors='replace',
                  newline='\n') as f:
            text = f.read()
    except OSError:
        return True
    # (comments are not commands)
    text = re.sub(r'\([^)]*\)', ' ', text)
    text = re.sub(r';.*', '', text)
    return bool(TORCH_RE.search(text))


def program_type(path: str) -> str:
    """The type of a program: 'sheet' (also without a mark) or 'profile'."""
    if profile_header(path) is not None:
        return 'profile'
    try:
        with open(path, encoding='utf-8', errors='replace',
                  newline='\n') as f:
            head = f.read(TYPE_HEAD)
    except OSError:
        return 'sheet'
    m = TYPE_RE.search(head)
    return m.group(1).lower() if m else 'sheet'


def is_simulated(settings: Any) -> bool:
    """True when every MCU of the configuration is a simulated one (the
    Linux process of the core: its serial is a socket in /tmp). The flag
    comes from the configuration the core runs with, not from a setting a
    user can change. Anything unclear counts as a real machine."""
    try:
        mcus = [v for k, v in settings.items()
                if k == 'mcu' or k.startswith('mcu ')]
        if not mcus:
            return False
        for sec in mcus:
            serial = str(sec.get('serial', ''))
            if not (serial.startswith('/tmp/')
                    and 'klipper_host_mcu' in serial):
                return False
        return True
    except (AttributeError, TypeError):
        return False


AXIS_TEST_RE = re.compile(
    r'^CNC_AXIS_TEST\s+AXIS=A\s+ANGLE=([-+]?\d+(?:\.\d+)?)\s*$')
AXIS_TEST_MAX = 360.


def axis_test_problem(line: str) -> Optional[str]:
    """The bench test of axis A turns A (and A2) only: the line must have
    exactly the axis A and an angle, nothing else (no X, Y, Z, F)."""
    m = AXIS_TEST_RE.match(line.strip().upper())
    if not m or abs(float(m.group(1))) > AXIS_TEST_MAX:
        return ('Skúška osi A smie otáčať len A (a A2), najviac o %d°, bez '
                'iných parametrov. || The axis A test turns only A (and '
                'A2), by %d degrees at most, with no other parameters.'
                % (AXIS_TEST_MAX, AXIS_TEST_MAX))
    return None


def profile_problem(header: Optional[Dict[str, Any]], torch: bool,
                    simulated: bool, allow_dry: bool, allow_burn: bool
                    ) -> Optional[str]:
    """Why a profile program must not start. In the simulation everything
    is allowed. On a real machine a dry run (no torch) needs the
    permission "dry run of profiles", burning needs its own permission
    "burning of profiles", both off by default (Administrator sets them)."""
    if header is None:
        return ('Program profilu nemá hlavičku UNIMO-PROFILE. || The '
                'profile program has no UNIMO-PROFILE header.')
    dry = bool(header.get('dry'))
    if dry and torch:
        return ('Suchý beh nesmie obsahovať príkazy horáka (M3, M4, M5). '
                '|| A dry run must have no torch commands (M3, M4, M5).')
    if simulated:
        return None
    if dry and not allow_dry:
        return ('Suchý beh profilov na skutočnom stroji nie je povolený. '
                'Správca ho povolí v Nastavenie. || A dry run of profiles '
                'on a real machine is not allowed. The administrator '
                'allows it in Settings.')
    if not dry and not allow_burn:
        return ('Pálenie profilov na skutočnom stroji je zablokované, kým '
                'ho Správca výslovne nepovolí v Nastavenie ("Povoliť '
                'pálenie profilov"). || Burning profiles on a real machine '
                'is blocked until the administrator allows it in Settings '
                '("Allow burning of profiles").')
    return None


def mode_problem(mode: str, ptype: str) -> Optional[str]:
    """Why a program of type ptype must not start in this work mode."""
    names = {'sheet': ('Plech', 'Sheet'), 'profile': ('Profil', 'Profile')}
    if ptype != mode:
        return ('Program je typu %s, ale stroj je v režime %s. Prepni režim '
                'a skús znova. || The program is of type %s, but the machine '
                'is in %s mode. Switch the mode and try again.'
                % (names[ptype][0], names[mode][0], names[ptype][1],
                   names[mode][1]))
    return None


def hash_pin(pin: str, salt: bytes) -> str:
    return hashlib.pbkdf2_hmac('sha256', pin.encode(), salt,
                               PBKDF2_ROUNDS).hex()

def gcode_pattern(commands: Any) -> Any:
    """Finds one of the commands in upper case text, read the way the core
    reads a line: an optional line number, no space needed after it, and
    a checksum or a parameter may follow the name directly."""
    names = [re.escape(c) + (r'(?![0-9.])' if c[-1:].isdigit()
                             else r'(?![A-Z_])')
             for c in sorted(commands) if c]
    if not names:
        return None
    return re.compile(r'^\s*(?:N[^A-Z_*;\n]*)?(%s)' % ('|'.join(names),),
                      re.MULTILINE)

def find_in_file(path: str, pattern: Any) -> Optional[str]:
    if pattern is None:
        return None
    with open(path, encoding='utf-8', errors='replace', newline='\n') as f:
        while True:
            lines = f.readlines(1 << 20)
            if not lines:
                return None
            m = pattern.search(''.join(lines).upper())
            if m:
                return m.group(1)

def is_backup_path(root: str, path: str) -> bool:
    full = os.path.join(root, path.lstrip('/'))
    parts = (os.path.normpath(full) + os.sep
             + os.path.realpath(full)).lower().split(os.sep)
    return BACKUP_DIR in parts

class StudioAccess:
    def __init__(self, config: ConfigHelper) -> None:
        self.server = config.get_server()
        self.eventloop = self.server.get_event_loop()
        self.admin_timeout = config.getfloat('admin_timeout', 0., minval=0.)
        self.remembered: Dict[str, Dict[str, str]] = {}
        gl = config.getlist('admin_gcode', None)
        self.admin_gcode: Set[str] = set(
            g.upper() for g in (gl if gl is not None else DEFAULT_ADMIN_GCODE))
        self.gcode_re = gcode_pattern(self.admin_gcode)
        database = self.server.lookup_component('database')
        database.register_local_namespace(NAMESPACE, forbidden=True)
        self.db = database.wrap_namespace(NAMESPACE)
        self.users: List[Dict[str, Any]] = []
        self.audit: List[Dict[str, Any]] = []
        # token -> {'user', 'role', 'last'}; connection uid -> token
        self.sessions: Dict[str, Dict[str, Any]] = {}
        self.conn_tokens: Dict[int, str] = {}
        # address (or '' for all) -> wrong PINs, waiting time, end of it
        self.failed: Dict[str, Dict[str, float]] = {}
        self.expire_timer = self.eventloop.register_timer(self._expire)
        self.work_mode = 'sheet'
        self.allow_dry = False
        self.allow_burn = False
        self._sim_cache = None
        self.server.register_notification(MODE_NOTIFY)
        for ep, rtypes, cb in [
                ('mode', RequestType.GET | RequestType.POST,
                 self._handle_mode),
                ('status', RequestType.GET, self._handle_status),
                ('login', RequestType.POST, self._handle_login),
                ('resume', RequestType.POST, self._handle_resume),
                ('logout', RequestType.POST, self._handle_logout),
                ('touch', RequestType.POST, self._handle_touch),
                ('settings', RequestType.GET | RequestType.POST,
                 self._handle_settings),
                ('profile_settings', RequestType.GET | RequestType.POST,
                 self._handle_profile_settings),
                ('users', RequestType.GET | RequestType.POST
                 | RequestType.DELETE, self._handle_users),
                ('audit', RequestType.GET, self._handle_audit)]:
            self.server.register_endpoint(OWN_PREFIX + ep, rtypes, cb)
        self.server.register_event_handler(
            'websockets:client_removed', self._client_removed)
        self._install_checks()

    async def component_init(self) -> None:
        self.users = await self.db.get('users', [])
        self.audit = await self.db.get('audit', [])
        self.remembered = await self.db.get('remembered', {})
        mode = await self.db.get('work_mode', 'sheet')
        self.work_mode = mode if mode in MODES else 'sheet'
        self.allow_dry = bool(await self.db.get('profile_dry', False))
        self.allow_burn = bool(await self.db.get('profile_burn', False))
        saved = await self.db.get('admin_timeout', None)
        if isinstance(saved, (int, float)) and saved >= 0:
            self.admin_timeout = float(saved)
        self.expire_timer.start(EXPIRE_POLL)

    # ------------------------------------------------------------ roles
    def setup_mode(self) -> bool:
        return not any(u['role'] == 'admin' for u in self.users)

    def _session(self, token: Optional[str]) -> Optional[Dict[str, Any]]:
        if not token:
            return None
        sess = self.sessions.get(token)
        if sess is None:
            sess = self._restore(token)
        return sess

    @staticmethod
    def _token_key(token: str) -> str:
        return hashlib.sha256(token.encode()).hexdigest()

    def _restore(self, token: str) -> Optional[Dict[str, Any]]:
        # A "stay logged in" session after a restart of the server; only
        # while the user still exists with the same role
        rec = self.remembered.get(self._token_key(token))
        if rec is None:
            return None
        if not any(u['name'] == rec['user'] and u['role'] == rec['role']
                   for u in self.users):
            self._forget(token)
            return None
        sess = {'user': rec['user'], 'role': rec['role'],
                'last': time.monotonic(), 'remember': True}
        self.sessions[token] = sess
        return sess

    def _forget(self, token: str) -> None:
        if self.remembered.pop(self._token_key(token), None) is not None:
            self.db['remembered'] = self.remembered

    def _caller(self, transport: Any, token: Optional[str]
                ) -> Dict[str, Any]:
        # The session of a request: its token, else its websocket
        sess = self._session(token)
        if sess is None and transport is not None:
            uid = getattr(transport, 'uid', None)
            sess = self._session(self.conn_tokens.get(uid))
        if sess is not None:
            return sess
        if self.setup_mode():
            return {'user': '', 'role': 'admin', 'setup': True}
        return {'user': '', 'role': 'operator'}

    def _gcode_needs_admin(self, script: str) -> Optional[str]:
        m = self.gcode_re.search(str(script).upper()) \
            if self.gcode_re is not None else None
        return m.group(1) if m else None

    def required(self, endpoint: str, rtype: RequestType,
                 args: Dict[str, Any]) -> Tuple[str, str]:
        """Who may do it ('open', 'login', 'admin') and what it is."""
        if endpoint in OPEN_CALLS:
            return 'open', endpoint
        if endpoint in ADMIN_READS or endpoint.startswith(ADMIN_PREFIXES):
            return 'admin', endpoint
        if endpoint == '/printer/gcode/script':
            script = str(args.get('script', ''))
            cmd = self._gcode_needs_admin(script)
            if cmd:
                return 'admin', 'G-code ' + cmd
            lines = [x.strip().upper() for x in script.split('\n')]
            # CNC_AXIS_STOP [AXIS=a]: stopping an extra axis, no login
            if all(x in OPEN_GCODE or x.split()[0] == 'CNC_AXIS_STOP'
                   for x in lines if x):
                return 'open', endpoint
            return 'login', endpoint
        if endpoint.startswith('/printer/'):
            # Calls of the core: the API server knows no "read" and
            # "write" for them, a GET would start a jog as well
            return 'login', endpoint
        if endpoint in OPERATOR_CALLS:
            return ('open' if rtype == RequestType.GET else 'login'), endpoint
        if rtype == RequestType.GET or endpoint == '/server/database/list':
            return 'open', endpoint
        if endpoint == '/server/database/item':
            ns = str(args.get('namespace', ''))
            return ('admin' if ns in PROTECTED_NAMESPACES else 'login',
                    'database ' + ns)
        return 'admin', endpoint

    def _install_checks(self) -> None:
        access = self
        orig_request = APIDefinition.request

        async def checked_request(api_def, args, request_type,
                                  transport=None, ip_addr=None, user=None):
            # Remote (core) endpoints are named without the /printer/
            # prefix: classify by the HTTP path, the same for every
            # transport
            path = api_def.http_path or api_def.endpoint
            token = None
            if isinstance(args, dict) and 'studio_token' in args:
                token = args['studio_token']
                if not path.startswith(OWN_PREFIX):
                    # Not an argument of the call itself
                    args = dict(args)
                    del args['studio_token']
            if ip_addr is not None:
                # Requests from inside the server have no address
                access.check(path, request_type, args, transport, token,
                             str(ip_addr))
                if path in IDLE_CALLS:
                    await access.check_idle()
                if path in START_CALLS:
                    access.check_versions()
                    await access.check_program(path, args)
                elif path == '/printer/gcode/script':
                    await access.check_script_program(args)
            return await orig_request(api_def, args, request_type,
                                      transport, ip_addr, user)
        APIDefinition.request = checked_request  # type: ignore

        from .application import FileUploadHandler, FileRequestHandler
        import tornado.web
        orig_post = FileUploadHandler.post
        orig_delete = FileRequestHandler.delete
        orig_get = FileRequestHandler.get

        def file_check(handler, what: str, level: str = 'admin') -> None:
            # Only a token proves the login: the id of a websocket is not
            # a secret (the server writes it to its log)
            token = handler.request.headers.get(TOKEN_HEADER) or \
                handler.get_argument('studio_token', None)
            try:
                access.check_level(level, what, what, None, token,
                                   handler.request.remote_ip)
            except access.server.error as e:
                # (the reason of an HTTP status takes only plain letters)
                raise tornado.web.HTTPError(
                    e.status_code, reason=str(e).split(' || ')[-1])

        async def checked_post(handler) -> None:
            target = handler._targets.get('root')
            root = (target.value.decode() if target is not None
                    and target.value else 'gcodes')
            try:
                file_check(handler, '/server/files/upload ' + root,
                           'login' if root == 'gcodes' else 'admin')
                if root == 'gcodes' and not handler.parse_failed:
                    why = await access.program_needs_admin(
                        handler._file.multipart_filename,
                        handler._file.filename)
                    if why:
                        file_check(handler, why)
            except Exception:
                handler._file.on_finish()
                handler._remove_temp_file()
                raise
            await orig_post(handler)

        async def checked_delete(handler, path: str) -> None:
            file_check(handler, '/server/files/delete ' + path)
            await orig_delete(handler, path)

        async def checked_get(handler, path: str, *args, **kwargs) -> None:
            # A snapshot of the work log holds the rates and the quotes
            if access.is_private_file(path) or is_backup_path(
                    handler.root, handler.parse_url_path(path)):
                file_check(handler, '/server/files/read ' + path)
            await orig_get(handler, path, *args, **kwargs)

        # The bridge to the socket of the core knows no calls, only bytes:
        # it would go around every check in this file
        from .websockets import BridgeSocket
        orig_bridge = BridgeSocket.get

        async def checked_bridge(handler, *args, **kwargs) -> None:
            file_check(handler, '/klippysocket')
            await orig_bridge(handler, *args, **kwargs)
        BridgeSocket.get = checked_bridge  # type: ignore
        FileUploadHandler.post = checked_post  # type: ignore
        FileRequestHandler.get = checked_get  # type: ignore
        FileRequestHandler.delete = checked_delete  # type: ignore

    @staticmethod
    def is_private_file(path: str) -> bool:
        return '.sqlite3' in str(path).lower()

    async def program_needs_admin(self, name: Optional[str],
                                  path: str) -> Optional[str]:
        # A program could do what the console refuses: look inside
        if os.path.splitext(str(name or '').strip())[1].lower() == '.ufp':
            return 'archive .ufp'     # unpacked by the server
        try:
            cmd = await self.eventloop.run_in_thread(
                find_in_file, path, self.gcode_re)
        except OSError:
            return None               # no file: the upload fails itself
        return 'program with ' + cmd if cmd else None

    def check_versions(self) -> None:
        upd = self.server.lookup_component('unimo_update', None)
        why = upd.start_problem() if upd is not None else ''
        if why:
            raise self.server.error(why, 409)

    def _gcodes_path(self, name: str) -> Optional[str]:
        fm = self.server.lookup_component('file_manager', None)
        if fm is None or not name:
            return None
        root = os.path.realpath(str(fm.get_directory('gcodes')))
        full = os.path.realpath(os.path.join(root, str(name).lstrip('/')))
        return full if full.startswith(root + os.sep) else None

    async def _check_file_mode(self, name: str) -> None:
        path = self._gcodes_path(name)
        ptype = 'sheet'
        if path is not None:
            ptype = await self.eventloop.run_in_thread(program_type, path)
        why = mode_problem(self.work_mode, ptype)
        if not why and ptype == 'profile' and path is not None:
            header = await self.eventloop.run_in_thread(profile_header, path)
            torch = await self.eventloop.run_in_thread(program_torch, path)
            why = profile_problem(header, torch, await self.simulated(),
                                  self.allow_dry, self.allow_burn)
        if why:
            raise self.server.error(why, 409)

    async def simulated(self) -> bool:
        """The core runs on simulated MCUs only (not a real machine)."""
        now = time.monotonic()
        if self._sim_cache and now - self._sim_cache[0] < 30.:
            return self._sim_cache[1]
        res = False
        try:
            kapis = self.server.lookup_component('klippy_apis')
            r = await kapis.query_objects({'configfile': ['settings']})
            res = is_simulated((r.get('configfile') or {}).get('settings'))
        except Exception:
            logging.exception("studio_access: simulation check failed")
        self._sim_cache = (now, res)
        return res

    async def check_program(self, path: str, args: Dict[str, Any]) -> None:
        """A program of another type than the work mode does not start,
        whichever way it is asked for (also the API port of the core)."""
        if path == '/printer/print/start':
            await self._check_file_mode(str((args or {}).get('filename', '')))
            return
        jq = self.server.lookup_component('job_queue', None)
        jobs = getattr(jq, 'queued_jobs', None) or {}
        names = [getattr(j, 'filename', '') for j in
                 (jobs.values() if isinstance(jobs, dict) else jobs)]
        if not names:
            names = ['']
        for name in names:
            await self._check_file_mode(name)

    async def check_script_program(self, args: Dict[str, Any]) -> None:
        script = str((args or {}).get('script', ''))
        for line in script.split('\n'):
            words = line.strip().upper()
            if words.startswith('CNC_AXIS_TEST'):
                why = axis_test_problem(words)
                if why:
                    raise self.server.error(why, 409)
            if words.startswith(('CNC_PATH ', 'CNC_PATH_LIMITS')) \
                    and not await self.simulated() \
                    and not (self.allow_dry or self.allow_burn):
                raise self.server.error(
                    "Dráha profilu na skutočnom stroji nie je povolená. "
                    "|| A profile path is not allowed on a real machine.",
                    409)
            if words.startswith('SDCARD_PRINT_FILE'):
                m = FILENAME_RE.search(line)
                name = m.group(1).strip('"') if m else ''
                await self._check_file_mode(name)

    async def _handle_mode(self, web_request: WebRequest) -> Dict[str, Any]:
        if web_request.get_request_type() == RequestType.POST:
            mode = web_request.get_str('mode')
            if mode not in MODES:
                raise self.server.error("unknown mode", 400)
            if mode != self.work_mode:
                # not while a job runs, the machine moves or a torch burns
                if self._job_active():
                    raise self.server.error(
                        "Počas behu sa režim nedá prepnúť. || The mode "
                        "cannot be switched while a program runs.", 409)
                await self.check_idle()
                self.work_mode = mode
                self.db['work_mode'] = mode
                self.log(self._req_caller(web_request), 'change',
                         'work mode ' + mode, self._ip(web_request))
                self.server.send_event(MODE_NOTIFY, {'mode': mode})
        sim = await self.simulated()
        return {'mode': self.work_mode, 'simulated': sim,
                'allow_dry': self.allow_dry, 'allow_burn': self.allow_burn,
                'rotary_ready': sim or self.allow_dry or self.allow_burn}

    async def check_idle(self) -> None:
        power = self.server.lookup_component('studio_power', None)
        why = await power.busy() if power is not None else None
        if why:
            raise self.server.error(why, 409)

    def check(self, endpoint: str, rtype: RequestType, args: Dict[str, Any],
              transport: Any, token: Optional[str], ip: str) -> None:
        try:
            level, why = self.required(endpoint, rtype, args)
        except Exception:
            logging.exception("studio_access: classification failed")
            level, why = 'admin', endpoint
        what = '' if endpoint.startswith(OWN_PREFIX) or (
            level != 'admin' and endpoint not in LOGGED_CALLS) \
            else self._describe(endpoint, args)
        if endpoint.startswith(COST_PREFIX) and rtype == RequestType.GET:
            what = ''
        # (user management logs its own entries)
        self.check_level(level, why, what, transport, token, ip)

    def check_level(self, level: str, why: str, what: str, transport: Any,
                    token: Optional[str], ip: str) -> None:
        """Refuses the call, or notes it in the change log (what)."""
        if level == 'open':
            return
        caller = self._caller(transport, token)
        if 'last' not in caller and not caller.get('setup'):
            self.log(caller, 'refused', why + ' (not logged in)', ip)
            raise self.server.error(
                "Na toto sa treba prihlásiť PIN-om. || "
                "Log in with a PIN to do this.", 403)
        if level == 'admin' and caller['role'] != 'admin':
            self.log(caller, 'refused', why, ip)
            raise self.server.error(
                "Only an administrator may do this (%s). Log in with an"
                " administrator PIN." % (why,), 403)
        if 'last' in caller:
            caller['last'] = time.monotonic()
        if what:
            self.log(caller, 'change', what, ip)

    def _describe(self, endpoint: str, args: Dict[str, Any]) -> str:
        if endpoint == '/printer/gcode/script':
            return 'G-code: ' + str(args.get('script', ''))[:120]
        keys = ('namespace', 'key', 'path', 'source', 'dest', 'name',
                'filename', 'action')
        extra = ' '.join('%s=%s' % (k, str(args[k])[:60])
                         for k in keys if k in args)
        return (endpoint + ' ' + extra).strip()

    # ------------------------------------------------------------ audit
    def log(self, caller: Dict[str, Any], kind: str, what: str,
            ip: Optional[str]) -> None:
        if caller.get('setup') and kind == 'change':
            what = '(setup mode) ' + what
        entry = {'time': time.time(), 'user': caller.get('user', ''),
                 'role': caller.get('role', ''), 'kind': kind, 'what': what,
                 'ip': ip or ''}
        last = self.audit[-1] if self.audit else {}
        if kind == 'refused' and entry['time'] - last.get('time', 0.) < 10. \
                and all(last.get(k) == entry[k]
                        for k in ('kind', 'what', 'ip', 'user')):
            return            # a held button repeats itself
        logging.info("studio_access: %s", entry)
        self.audit.append(entry)
        del self.audit[:-AUDIT_MAX]
        self.db['audit'] = self.audit

    # --------------------------------------------------------- sessions
    def _bind(self, web_request: WebRequest, token: str) -> None:
        conn = web_request.get_client_connection()
        uid = getattr(conn, 'uid', None)
        if uid is not None:
            self.conn_tokens[uid] = token

    def _notify(self, token: str, reason: str) -> None:
        # Only to the connections of this session (the mask argument of
        # notify_clients excludes clients, it does not select them)
        wsm = self.server.lookup_component('websockets')
        for uid, tok in self.conn_tokens.items():
            client = wsm.get_client(uid) if tok == token else None
            if client is not None:
                client.queue_message({
                    'jsonrpc': '2.0',
                    'method': 'notify_studio_access_changed',
                    'params': [{'reason': reason}]})

    def _end(self, token: str, reason: str = 'logout') -> None:
        self._notify(token, reason)
        self.sessions.pop(token, None)
        self._forget(token)
        for uid in [u for u, t in self.conn_tokens.items() if t == token]:
            del self.conn_tokens[uid]

    def _expire(self, eventtime: float) -> float:
        now = time.monotonic()
        if self.admin_timeout > 0 and self._job_active():
            for sess in self.sessions.values():
                sess['last'] = now
            return eventtime + EXPIRE_POLL
        for token, sess in list(self.sessions.items()):
            if sess['role'] == 'admin' and self.admin_timeout > 0 and \
                    not sess.get('remember') and \
                    now - sess['last'] > self.admin_timeout:
                self.log(sess, 'logout', 'inactivity timeout', None)
                self._end(token, 'timeout')
        return eventtime + EXPIRE_POLL

    def _job_active(self) -> bool:
        try:
            kconn = self.server.lookup_component('klippy_connection')
            stats = self.server.lookup_component('job_state')
            return kconn.is_ready() and stats.get_last_stats().get(
                'state') in ('printing', 'paused')
        except Exception:
            return False

    def _client_removed(self, conn: Any) -> None:
        # The session stays (a reconnect resumes it with its token)
        self.conn_tokens.pop(getattr(conn, 'uid', None), None)

    def _status(self, caller: Dict[str, Any]) -> Dict[str, Any]:
        remaining = None
        if caller['role'] == 'admin' and 'last' in caller and \
                self.admin_timeout > 0 and not caller.get('remember'):
            remaining = max(0., self.admin_timeout
                            - (time.monotonic() - caller['last']))
        return {'role': caller['role'], 'user': caller.get('user', ''),
                'logged_in': 'last' in caller,
                'remember': bool(caller.get('remember')),
                'setup_mode': self.setup_mode(),
                'admin_timeout': self.admin_timeout,
                'remaining': remaining,
                'users': len(self.users)}

    def _req_caller(self, web_request: WebRequest) -> Dict[str, Any]:
        return self._caller(web_request.get_client_connection(),
                            web_request.get_str('studio_token', None))

    def _ip(self, web_request: WebRequest) -> str:
        return str(web_request.get_ip_address() or '')

    async def _handle_status(self, web_request: WebRequest) -> Dict[str, Any]:
        return self._status(self._req_caller(web_request))

    def _login_wait(self, ip: str, now: float) -> int:
        for key, f in list(self.failed.items()):
            if now - f['time'] > FAIL_FORGET:
                del self.failed[key]
        until = max([self.failed[k]['until'] for k in (ip, '')
                     if k in self.failed] or [0.])
        return int(math.ceil(max(0., until - now)))

    def _login_failed(self, ip: str, now: float) -> None:
        for key, limit in ((ip, FAIL_LIMIT), ('', FAIL_LIMIT_ALL)):
            f = self.failed.setdefault(
                key, {'count': 0, 'lock': FAIL_LOCK, 'until': 0.})
            f['time'] = now
            f['count'] += 1
            if f['count'] >= limit:
                f['count'] = 0
                f['until'] = now + f['lock']
                f['lock'] = min(f['lock'] * 2., FAIL_LOCK_MAX)

    async def _handle_login(self, web_request: WebRequest) -> Dict[str, Any]:
        pin = web_request.get_str('pin')
        ip = self._ip(web_request)
        now = time.monotonic()
        wait = self._login_wait(ip, now)
        if wait > 0:
            raise self.server.error(
                "Príliš veľa nesprávnych PIN-ov, počkaj %d s. || "
                "Too many wrong PINs, wait %d s." % (wait, wait), 429)
        user = None
        for u in self.users:
            if hmac.compare_digest(hash_pin(pin, bytes.fromhex(u['salt'])),
                                   u['hash']):
                user = u
                break
        if user is None:
            self._login_failed(ip, now)
            self.log({'user': '', 'role': ''}, 'login_failed', 'wrong PIN',
                     ip)
            raise self.server.error("Nesprávny PIN || Wrong PIN", 401)
        self.failed.pop(ip, None)
        old = self.conn_tokens.get(getattr(
            web_request.get_client_connection(), 'uid', None))
        if old:
            self._end(old)
        token = secrets.token_urlsafe(24)
        sess = {'user': user['name'], 'role': user['role'], 'last': now}
        if web_request.get_boolean('remember', False):
            sess['remember'] = True
            self.remembered[self._token_key(token)] = {
                'user': user['name'], 'role': user['role']}
            self.db['remembered'] = self.remembered
        self.sessions[token] = sess
        self._bind(web_request, token)
        self.log(sess, 'login', 'PIN login', ip)
        res = self._status(sess)
        res['token'] = token
        return res

    async def _handle_resume(self, web_request: WebRequest) -> Dict[str, Any]:
        token = web_request.get_str('token')
        sess = self._session(token)
        if sess is None:
            raise self.server.error("Session expired", 401)
        self._bind(web_request, token)
        return self._status(sess)

    async def _handle_logout(self, web_request: WebRequest) -> Dict[str, Any]:
        token = web_request.get_str('studio_token', None) or \
            self.conn_tokens.get(getattr(
                web_request.get_client_connection(), 'uid', None))
        sess = self._session(token)
        if sess is not None:
            self.log(sess, 'logout', 'logout', self._ip(web_request))
            self._end(token)
        return self._status(self._req_caller(web_request))

    async def _handle_touch(self, web_request: WebRequest) -> Dict[str, Any]:
        caller = self._req_caller(web_request)
        if 'last' in caller:
            caller['last'] = time.monotonic()
        return self._status(caller)

    async def _handle_settings(self, web_request: WebRequest
                               ) -> Dict[str, Any]:
        if web_request.get_request_type() == RequestType.POST:
            self._require_admin(web_request)
            value = web_request.get_float('admin_timeout')
            if value < 0 or value > 7 * 86400:
                raise self.server.error("admin_timeout out of range", 400)
            self.admin_timeout = value
            self.db['admin_timeout'] = value
            self.log(self._req_caller(web_request), 'change',
                     'admin_timeout %d s' % (value,),
                     self._ip(web_request))
        return {'admin_timeout': self.admin_timeout}

    async def _handle_profile_settings(self, web_request: WebRequest
                                       ) -> Dict[str, Any]:
        # "Povoliť suchý beh profilov" and "Povoliť pálenie profilov": two
        # separate permissions of the administrator, both off by default
        if web_request.get_request_type() == RequestType.POST:
            caller = self._require_admin(web_request)
            for key, attr in (('allow_dry', 'profile_dry'),
                              ('allow_burn', 'profile_burn')):
                val = web_request.get(key, None)
                if val is None:
                    continue
                val = bool(val) and str(val).lower() not in ('0', 'false')
                setattr(self, 'allow_dry' if key == 'allow_dry'
                        else 'allow_burn', val)
                self.db[attr] = val
                self.log(caller, 'change', '%s %s' % (attr, val),
                         self._ip(web_request))
        return {'allow_dry': self.allow_dry, 'allow_burn': self.allow_burn,
                'simulated': await self.simulated()}

    def _require_admin(self, web_request: WebRequest) -> Dict[str, Any]:
        caller = self._req_caller(web_request)
        if caller['role'] != 'admin':
            raise self.server.error("Only an administrator may do this", 403)
        return caller

    async def _handle_users(self, web_request: WebRequest) -> Any:
        caller = self._require_admin(web_request)
        rtype = web_request.get_request_type()
        if rtype == RequestType.GET:
            return {'users': [{'name': u['name'], 'role': u['role']}
                              for u in self.users]}
        name = web_request.get_str('name').strip()[:32]
        if not name:
            raise self.server.error("A user needs a name", 400)
        others = [u for u in self.users if u['name'] != name]
        if rtype == RequestType.DELETE:
            if len(others) == len(self.users):
                raise self.server.error("No user %s" % (name,), 404)
            if others and not any(u['role'] == 'admin' for u in others):
                raise self.server.error(
                    "The last administrator can only be removed together"
                    " with all other users", 400)
            self.users = others
            what = 'user %s removed' % (name,)
        else:
            role = web_request.get_str('role')
            if role not in ROLES:
                raise self.server.error("Role must be operator or admin",
                                        400)
            pin = web_request.get_str('pin', '')
            # The setup wizard creates the administrator with a password
            # (8 to 12 digits, the login has a numeric keypad only);
            # operators and later admin PINs stay
            # 4 to 8 digits. Login takes either (same hash).
            password = web_request.get_str('password', '')
            if password:
                if role != 'admin':
                    raise self.server.error(
                        "Only an administrator has a password", 400)
                if not PASSWORD_RE.match(password):
                    raise self.server.error(
                        "The password must have 8 to 12 digits", 400)
                pin = password
            old = [u for u in self.users if u['name'] == name]
            if not pin and not old:
                raise self.server.error("A new user needs a PIN", 400)
            if pin:
                if not password and not PIN_RE.match(pin):
                    raise self.server.error("The PIN must have 4 to 8"
                                            " digits", 400)
                for u in others:
                    if hmac.compare_digest(
                            hash_pin(pin, bytes.fromhex(u['salt'])),
                            u['hash']):
                        raise self.server.error(
                            "This PIN is used by another user", 400)
                salt = os.urandom(16)
                entry = {'name': name, 'role': role, 'salt': salt.hex(),
                         'hash': hash_pin(pin, salt)}
            else:
                entry = dict(old[0], role=role)
            if old and old[0]['role'] == 'admin' and role != 'admin' and \
                    not any(u['role'] == 'admin' for u in others) and others:
                raise self.server.error("At least one administrator is"
                                        " needed", 400)
            self.users = others + [entry]
            what = 'user %s saved (%s%s)' % (name, role,
                                             ', new PIN' if pin else '')
        self.db['users'] = self.users
        self.log(caller, 'users', what, self._ip(web_request))
        # Sessions of a removed or changed user end
        for token, sess in list(self.sessions.items()):
            if sess['user'] == name and sess is not caller:
                self._end(token, 'user_changed')
        return {'users': [{'name': u['name'], 'role': u['role']}
                          for u in self.users]}

    async def _handle_audit(self, web_request: WebRequest) -> Dict[str, Any]:
        self._require_admin(web_request)
        limit = web_request.get_int('limit', 100)
        return {'entries': list(reversed(self.audit))[:max(1, limit)]}

def load_component(config: ConfigHelper) -> StudioAccess:
    return StudioAccess(config)
