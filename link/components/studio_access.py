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
# Users log in with a PIN. A connection without a login is an operator.
# As long as no admin user exists the machine is in setup mode and every
# connection is an admin (first start, nothing to protect yet).
#
# The check is in the server, not only in the interface: every API call
# (websocket, HTTP, uploads, file deletes) is classified and calls that
# change the setup need an admin session. Reading is always allowed.
# Emergency stop, restart after an E-stop and all job control stay open
# for everybody. An admin session ends after admin_timeout seconds
# without activity. Logins, logouts, refused calls and every change made
# by an admin go to an audit log (who, when, what).
#
# This is an access control of the interface, not a safety function: the
# E-stop and all safety circuits are hardware.
#
# [studio_access]
# admin_timeout: 300          # seconds of inactivity until logout
# admin_gcode: ...            # G-code commands only for admins (list)
from __future__ import annotations
import hashlib
import hmac
import logging
import os
import re
import secrets
import time
from typing import TYPE_CHECKING, Any, Dict, List, Optional, Set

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
FAIL_LIMIT = 5             # failed logins per address ...
FAIL_LOCK = 30.            # ... lock it for this many seconds
EXPIRE_POLL = 5.

DEFAULT_ADMIN_GCODE = [
    'SAVE_CONFIG', 'SAVE_VARIABLE', 'CNC_TOOL_SET', 'CNC_TOOL_DELETE',
    'SET_KINEMATIC_POSITION', 'FORCE_MOVE', 'RUN_SHELL_COMMAND',
    'CNC_HORIZON', 'SET_TMC_CURRENT', 'SET_TMC_FIELD', 'FIRMWARE_UPDATE',
    'FLUIDNC_RAW']

# Calls that change something and are open to operators. Everything else
# that is not a plain read (GET) needs an admin.
OPERATOR_CALLS = {
    '/printer/gcode/script',          # filtered by admin_gcode
    '/printer/print/start', '/printer/print/pause', '/printer/print/resume',
    '/printer/print/cancel', '/printer/emergency_stop', '/printer/restart',
    '/printer/firmware_restart', '/printer/objects/subscribe',
    '/printer/objects/query', '/printer/objects/list', '/printer/info',
    '/server/connection/identify', '/server/websocket/id',
    '/server/files/metascan', '/server/job_queue/job',
    '/server/job_queue/start', '/server/job_queue/pause',
    '/server/job_queue/jump',
    '/server/studio_access/login', '/server/studio_access/resume',
    '/server/studio_access/logout', '/server/studio_access/touch',
    '/server/studio_access/status',
    # work log: recording hints, notes and "replaced" (deleting records,
    # the limits and the backup stay admin only)
    '/server/studio_history/prepare', '/server/studio_history/update',
    '/server/studio_history/consumables',
}
# Never refused, whatever the session (the E-stop of the interface and
# getting the machine back after it)
ALWAYS_OPEN = ('/printer/emergency_stop', '/printer/firmware_restart',
               '/printer/restart')
# Reads that would hand out a way around the roles
ADMIN_READS = ('/access/api_key', '/access/oneshot_token',
               '/access/users/list', '/server/studio_access/users',
               '/server/studio_access/audit')
# Everything below these paths needs an admin (FluidNC bridge config,
# restart of the board, connection of the bridge, setup wizard scans)
ADMIN_PREFIXES = ('/printer/fluidnc/config', '/printer/fluidnc/restart_board',
                  '/printer/fluidnc/setup', '/server/studio_setup/')
# Database namespaces only admins may change (others: interface data)
PROTECTED_NAMESPACES = ('unimo_studio', 'moonraker', 'update_manager',
                        'database', NAMESPACE)

def hash_pin(pin: str, salt: bytes) -> str:
    return hashlib.pbkdf2_hmac('sha256', pin.encode(), salt,
                               PBKDF2_ROUNDS).hex()

class StudioAccess:
    def __init__(self, config: ConfigHelper) -> None:
        self.server = config.get_server()
        self.eventloop = self.server.get_event_loop()
        self.admin_timeout = config.getfloat('admin_timeout', 300., above=30.)
        gl = config.getlist('admin_gcode', None)
        self.admin_gcode: Set[str] = set(
            g.upper() for g in (gl if gl is not None else DEFAULT_ADMIN_GCODE))
        database = self.server.lookup_component('database')
        database.register_local_namespace(NAMESPACE, forbidden=True)
        self.db = database.wrap_namespace(NAMESPACE)
        self.users: List[Dict[str, Any]] = []
        self.audit: List[Dict[str, Any]] = []
        # token -> {'user', 'role', 'last'}; connection uid -> token
        self.sessions: Dict[str, Dict[str, Any]] = {}
        self.conn_tokens: Dict[int, str] = {}
        self.failed: Dict[str, List[float]] = {}
        self.expire_timer = self.eventloop.register_timer(self._expire)
        for ep, rtypes, cb in [
                ('status', RequestType.GET, self._handle_status),
                ('login', RequestType.POST, self._handle_login),
                ('resume', RequestType.POST, self._handle_resume),
                ('logout', RequestType.POST, self._handle_logout),
                ('touch', RequestType.POST, self._handle_touch),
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
        self.expire_timer.start(EXPIRE_POLL)

    # ------------------------------------------------------------ roles
    def setup_mode(self) -> bool:
        return not any(u['role'] == 'admin' for u in self.users)

    def _session(self, token: Optional[str]) -> Optional[Dict[str, Any]]:
        if not token:
            return None
        return self.sessions.get(token)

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
        for line in str(script).splitlines():
            line = line.split(';', 1)[0].strip()
            if not line:
                continue
            words = line.split()
            if re.match(r'^N\d+$', words[0], re.I) and len(words) > 1:
                words = words[1:]
            cmd = words[0].upper()
            if cmd in self.admin_gcode:
                return cmd
        return None

    def required(self, endpoint: str, rtype: RequestType,
                 args: Dict[str, Any]) -> Optional[str]:
        # None = open to operators, else a short reason for the log
        if endpoint in ALWAYS_OPEN:
            return None
        if endpoint in ADMIN_READS or endpoint.startswith(ADMIN_PREFIXES):
            return endpoint
        if endpoint == '/printer/gcode/script':
            cmd = self._gcode_needs_admin(args.get('script', ''))
            return 'G-code ' + cmd if cmd else None
        if endpoint == '/server/database/item':
            ns = args.get('namespace', '')
            if rtype == RequestType.GET:
                return None
            return ('database ' + ns) if ns in PROTECTED_NAMESPACES else None
        if endpoint == '/server/database/list' or rtype == RequestType.GET:
            return None
        if endpoint in OPERATOR_CALLS:
            return None
        return endpoint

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
            return await orig_request(api_def, args, request_type,
                                      transport, ip_addr, user)
        APIDefinition.request = checked_request  # type: ignore

        from .application import FileUploadHandler, FileRequestHandler
        import tornado.web
        orig_post = FileUploadHandler.post
        orig_delete = FileRequestHandler.delete

        def file_check(handler, what: str) -> None:
            conn = None
            conn_id = handler.get_argument('connection_id', None)
            if conn_id is not None:
                try:
                    wsm = access.server.lookup_component('websockets')
                    conn = wsm.get_client_ws(int(conn_id))
                except Exception:
                    conn = None
            try:
                access.check(what, RequestType.POST, {}, conn,
                             handler.get_argument('studio_token', None),
                             handler.request.remote_ip)
            except access.server.error as e:
                raise tornado.web.HTTPError(e.status_code, reason=str(e))

        async def checked_post(handler) -> None:
            target = handler._targets.get('root')
            root = (target.value.decode() if target is not None
                    and target.value else 'gcodes')
            if root != 'gcodes':
                file_check(handler, '/server/files/upload ' + root)
            await orig_post(handler)

        async def checked_delete(handler, path: str) -> None:
            file_check(handler, '/server/files/delete ' + path)
            await orig_delete(handler, path)
        FileUploadHandler.post = checked_post  # type: ignore
        FileRequestHandler.delete = checked_delete  # type: ignore

    def check(self, endpoint: str, rtype: RequestType, args: Dict[str, Any],
              transport: Any, token: Optional[str], ip: str) -> None:
        try:
            why = self.required(endpoint, rtype, args)
        except Exception:
            logging.exception("studio_access: classification failed")
            why = endpoint
        if why is None:
            return
        caller = self._caller(transport, token)
        if caller['role'] != 'admin':
            self.log(caller, 'refused', why, ip)
            raise self.server.error(
                "Only an administrator may do this (%s). Log in with an"
                " administrator PIN." % (why,), 403)
        if 'last' in caller:
            caller['last'] = time.monotonic()
        if not endpoint.startswith(OWN_PREFIX):
            # (user management logs its own entries)
            self.log(caller, 'change', self._describe(endpoint, args), ip)

    def _describe(self, endpoint: str, args: Dict[str, Any]) -> str:
        if endpoint == '/printer/gcode/script':
            return 'G-code: ' + str(args.get('script', ''))[:120]
        keys = ('namespace', 'key', 'path', 'source', 'dest', 'name',
                'filename')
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
        for uid in [u for u, t in self.conn_tokens.items() if t == token]:
            del self.conn_tokens[uid]

    def _expire(self, eventtime: float) -> float:
        now = time.monotonic()
        for token, sess in list(self.sessions.items()):
            if sess['role'] == 'admin' and \
                    now - sess['last'] > self.admin_timeout:
                self.log(sess, 'logout', 'inactivity timeout', None)
                self._end(token, 'timeout')
        return eventtime + EXPIRE_POLL

    def _client_removed(self, conn: Any) -> None:
        # The session stays (a reconnect resumes it with its token)
        self.conn_tokens.pop(getattr(conn, 'uid', None), None)

    def _status(self, caller: Dict[str, Any]) -> Dict[str, Any]:
        remaining = None
        if caller['role'] == 'admin' and 'last' in caller:
            remaining = max(0., self.admin_timeout
                            - (time.monotonic() - caller['last']))
        return {'role': caller['role'], 'user': caller.get('user', ''),
                'logged_in': 'last' in caller,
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

    async def _handle_login(self, web_request: WebRequest) -> Dict[str, Any]:
        pin = web_request.get_str('pin')
        ip = self._ip(web_request)
        now = time.monotonic()
        fails = [t for t in self.failed.get(ip, []) if now - t < FAIL_LOCK]
        self.failed[ip] = fails
        if len(fails) >= FAIL_LIMIT:
            raise self.server.error(
                "Too many wrong PINs, wait %d s" % (FAIL_LOCK,), 429)
        user = None
        for u in self.users:
            if hmac.compare_digest(hash_pin(pin, bytes.fromhex(u['salt'])),
                                   u['hash']):
                user = u
                break
        if user is None:
            fails.append(now)
            self.log({'user': '', 'role': ''}, 'login_failed', 'wrong PIN',
                     ip)
            raise self.server.error("Wrong PIN", 401)
        old = self.conn_tokens.get(getattr(
            web_request.get_client_connection(), 'uid', None))
        if old:
            self._end(old)
        token = secrets.token_urlsafe(24)
        sess = {'user': user['name'], 'role': user['role'], 'last': now}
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
