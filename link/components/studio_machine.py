# Unimo Link: moving the dimensions of the machine into machine.cfg
#
# Until v0.8.4 the dimensions of the machine lived in three places: the
# config, cnc_axis_a.json and the machine profile in the database of Studio.
# From v0.8.5 machine.cfg is the only place. This component compares the old
# places on the first start and, when the administrator confirms, writes
# the new sections into machine.cfg after a backup (comments and hand made
# changes stay; the old files are not deleted, only no longer read).
#
# Endpoints (administrator only; studio_access enforces it on the server):
#   GET  /server/studio_machine/migration     what would be written
#   POST /server/studio_machine/migrate       choices={"chuck.axis_y": "json"}
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
from __future__ import annotations
import os
import sys
from typing import TYPE_CHECKING, Any, Dict

from ..common import RequestType, WebRequest

if TYPE_CHECKING:
    from ..confighelper import ConfigHelper

_HERE = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), 'studio'))
import machine_cfg  # noqa: E402

PREFIX = '/server/studio_machine/'
STUDIO_NAMESPACE = 'unimo_studio'


class StudioMachine:
    def __init__(self, config: ConfigHelper) -> None:
        self.server = config.get_server()
        self.cfg_name = config.get('config_file', 'machine.cfg')
        self.axis_json = config.get('axis_json', 'cnc_axis_a.json')
        self.server.register_endpoint(
            PREFIX + 'migration', RequestType.GET, self._handle_migration)
        self.server.register_endpoint(
            PREFIX + 'migrate', RequestType.POST, self._handle_migrate)

    def _paths(self):
        fm = self.server.lookup_component('file_manager')
        root = str(fm.get_directory('config'))
        cfg = os.path.join(root, self.cfg_name)
        if not os.path.isfile(cfg):
            cfg = os.path.join(root, 'printer.cfg')
        return (os.path.realpath(cfg), os.path.join(root, self.axis_json),
                os.path.join(root, 'unimo_cfg_backups'))

    async def _profile(self):
        db = self.server.lookup_component('database')
        ns = db.wrap_namespace(STUDIO_NAMESPACE)
        try:
            prof = await ns.get('machine_profile', None)
        except Exception:
            prof = None
        return prof if isinstance(prof, dict) else None

    async def _handle_migration(self, web_request: WebRequest
                                ) -> Dict[str, Any]:
        cfg, js, _ = self._paths()
        try:
            return machine_cfg.analyse(cfg, js, await self._profile())
        except (IOError, OSError) as e:
            raise self.server.error('Cannot read %s: %s' % (cfg, e), 500)

    async def _job_running(self) -> bool:
        try:
            kapis = self.server.lookup_component('klippy_apis')
            res = await kapis.query_objects({'print_stats': None}, {})
            st = (res.get('print_stats') or {}).get('state', '')
            return st in ('printing', 'paused')
        except Exception:
            return False

    async def _handle_migrate(self, web_request: WebRequest
                              ) -> Dict[str, Any]:
        if await self._job_running():
            raise self.server.error(
                'Počas úlohy sa machine.cfg nemení. || machine.cfg is not '
                'changed during a job.', 409)
        choices = web_request.get('choices', {})
        if not isinstance(choices, dict):
            choices = {}
        cfg, js, backups = self._paths()
        try:
            return machine_cfg.migrate(cfg, js, await self._profile(),
                                       choices, backups)
        except ValueError as e:
            raise self.server.error(str(e), 400)
        except (IOError, OSError) as e:
            raise self.server.error('Cannot write %s: %s' % (cfg, e), 500)


def load_component(config: ConfigHelper) -> StudioMachine:
    return StudioMachine(config)
