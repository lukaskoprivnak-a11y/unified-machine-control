# Studio power menu: shut down or restart the whole system from the panel
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# POST /server/studio_power/action {action: shutdown|reboot}
# GET  /server/studio_power/status
#
# Only for a logged in user (either role; checked by studio_access for
# every call, not only by the interface) and refused while a job runs or
# the machine moves (stop the job first). When the core runs but does not
# tell its state, the answer is no as well.
# Before the system goes down: torch / spindle off (M5), motors released
# (M84), the work log saved. The system itself is stopped by the root
# helper (scripts/unimo-root-helper poweroff|reboot, a fixed sudoers rule
# without arguments, like the update steps), which acts a few seconds
# later so this answer still reaches the panel.
#
# This is a convenience of the interface, not a safety function: E-STOP
# and all safety circuits are hardware. The main switch of the machine
# is still the way to cut the power.
#
# [studio_power]
# helper: /usr/local/lib/unimo/unimo-root-helper
# simulate: False       # True: do everything except the real shutdown
from __future__ import annotations
import logging
import subprocess
import time
from typing import TYPE_CHECKING, Any, Dict, Optional

from ..common import RequestType, WebRequest

if TYPE_CHECKING:
    from ..confighelper import ConfigHelper

PREFIX = '/server/studio_power/'
# Action of the interface -> command of the root helper. Every command
# here must be in scripts/unimo-root-helper and in the sudo rule written
# by scripts/install-root-helper.sh (test/studio/test_sudo_commands.py)
HELPER_COMMANDS = {'shutdown': 'poweroff', 'reboot': 'reboot'}
PENDING_MAX = 120.     # the system is still here: let the user try again
UNKNOWN = ('Stav stroja sa nedá zistiť, skús to znova. || '
           'The state of the machine is not known, try again.')
BUSY_MOTION = ('run', 'jog', 'hold', 'held', 'stopping')


def busy_reason(status: Dict[str, Any]) -> Optional[str]:
    """Why the system must not go down now (None = it may)."""
    ps = (status.get('print_stats') or {}).get('state')
    if ps in ('printing', 'paused'):
        return ('Beží alebo je pozastavená úloha, najprv ju zastav. || '
                'A job is running or paused, stop it first.')
    mv = (status.get('cnc_motion') or {}).get('state')
    if mv in BUSY_MOTION:
        return ('Stroj sa hýbe alebo je pozastavený, najprv ho zastav. || '
                'The machine is moving or on hold, stop it first.')
    # homing, probing, a move from the console: no job and no CNC state
    vel = (status.get('motion_report') or {}).get('live_velocity') or 0.
    th = status.get('toolhead') or {}
    queued = ((th.get('print_time') or 0.)
              - (th.get('estimated_print_time') or 0.))
    if abs(vel) > 0.01 or queued > 0.5:
        return ('Stroj sa hýbe, počkaj na koniec pohybu. || '
                'The machine is moving, wait for the end of the move.')
    for key, val in status.items():
        if key.startswith('cnc_tool ') and \
                (val or {}).get('phase') not in (None, 'off'):
            return ('Horák alebo vreteno je zapnuté, najprv ho vypni. || '
                    'The torch or spindle is on, switch it off first.')
    return None


class StudioPower:
    def __init__(self, config: ConfigHelper) -> None:
        self.server = config.get_server()
        self.helper = config.get(
            'helper', '/usr/local/lib/unimo/unimo-root-helper')
        self.simulate = config.getboolean('simulate', False)
        self.pending: Optional[str] = None
        self.pending_since = 0.
        self.server.register_endpoint(
            PREFIX + 'status', RequestType.GET, self._handle_status)
        self.server.register_endpoint(
            PREFIX + 'action', RequestType.POST, self._handle_action)
        self.server.register_notification('studio_power:studio_power_going')

    def _run_helper(self, action: str) -> None:
        r = subprocess.run(['sudo', '-n', self.helper, HELPER_COMMANDS[action]],
                           capture_output=True, text=True, timeout=15)
        if r.returncode != 0:
            logging.info('studio_power: helper failed (%d): %s',
                         r.returncode, (r.stderr or '').strip()[-300:])
            raise self.server.error(
                'Pomocník na vypnutie nie je nainštalovaný alebo sudo '
                'pýta heslo (spusti scripts/install-root-helper.sh). || '
                'The power helper is not installed or sudo asks for a '
                'password (run scripts/install-root-helper.sh).', 500)

    def _helper_ok(self) -> bool:
        """Every command of the menu is allowed without a password."""
        try:
            return all(subprocess.run(
                ['sudo', '-n', '-l', self.helper, cmd],
                capture_output=True, timeout=10).returncode == 0
                for cmd in HELPER_COMMANDS.values())
        except Exception:
            return False

    async def _machine_status(self) -> Dict[str, Any]:
        kapis = self.server.lookup_component('klippy_apis')
        names = await kapis.get_object_list()
        want: Dict[str, Any] = {'print_stats': None}
        for n in ('cnc_motion', 'motion_report', 'toolhead'):
            if n in names:
                want[n] = None
        for n in names:
            if n.startswith('cnc_tool '):
                want[n] = ['phase']
        return await kapis.query_objects(want)

    def _core_ready(self) -> bool:
        # Not ready (stopped, starting, halted after an E-stop or an
        # error): the core cannot move the machine
        return self.server.lookup_component('klippy_connection').is_ready()

    async def busy(self) -> Optional[str]:
        """Why the machine must not lose its computer now, None = idle."""
        if not self._core_ready():
            return None
        try:
            return busy_reason(await self._machine_status())
        except Exception:
            logging.exception('studio_power: no state of the machine')
            # The core ended just now, or it is there and does not answer
            return UNKNOWN if self._core_ready() else None

    def _pending(self) -> Optional[str]:
        if self.pending and \
                time.monotonic() - self.pending_since > PENDING_MAX:
            self.pending = None
        return self.pending

    async def _handle_status(self, web_request: WebRequest
                             ) -> Dict[str, Any]:
        return {'simulate': self.simulate,
                'helper': self.simulate or self._helper_ok(),
                'pending': self._pending(),
                'busy': await self.busy()}

    async def _handle_action(self, web_request: WebRequest
                             ) -> Dict[str, Any]:
        action = web_request.get_str('action')
        if action not in HELPER_COMMANDS:
            raise self.server.error('Unknown action', 400)
        if self._pending():
            raise self.server.error('Already in progress', 409)
        why = await self.busy()
        if why:
            raise self.server.error(why, 409)
        steps = []
        if self._core_ready():
            kapis = self.server.lookup_component('klippy_apis')
            for script in ('M5', 'M84'):
                try:
                    await kapis.run_gcode(script)
                    steps.append(script)
                except Exception:
                    logging.exception('studio_power: %s failed', script)
        try:
            hist = self.server.lookup_component('studio_history', None)
            if hist is not None:
                hist.tracker.checkpoint()
                steps.append('history')
        except Exception:
            logging.exception('studio_power: saving the work log failed')
        if self.simulate:
            logging.info('studio_power: SIMULATED %s (helper command %s, %s)',
                         action, HELPER_COMMANDS[action], steps)
        else:
            self._run_helper(action)
            self.pending = action
            self.pending_since = time.monotonic()
            # the other panels of the machine say so too, instead of a
            # warning about a lost connection
            self.server.send_event('studio_power:studio_power_going',
                                   {'action': action})
        logging.info('studio_power: %s requested, steps %s', action, steps)
        return {'action': action, 'simulated': self.simulate,
                'steps': steps}


def load_component(config: ConfigHelper) -> StudioPower:
    return StudioPower(config)
