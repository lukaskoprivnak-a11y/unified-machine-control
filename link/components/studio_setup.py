# -*- coding: utf-8 -*-
# Setup wizard of Unimo Studio: finding boards (read only)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# A component for the API server (Moonraker, GNU GPLv3), installed as a
# symbolic link into moonraker/components by
# scripts/install-link-components.sh and enabled with a [studio_setup]
# section in moonraker.conf.
#
#   GET /server/studio_setup/scan     FluidNC boards in the local /24
#                                     networks and USB serial ports
#   GET /server/studio_setup/probe    one address (manual entry): ?host=
#   GET /server/studio_setup/serial_ids   /dev/serial/by-id names
#   GET /server/studio_setup/dfu_list     boards in USB DFU mode (dfu-util -l)
#   POST .../fw_build                     compile the firmware (board, config)
#   GET  .../fw_status                    state and log of build / write
#   GET  .../uart_probe                   read-only chip id over UART
#   POST .../fw_flash                     write it over USB DFU; only with
#                                         confirm=true (the interface asks)
#
# Both only read: HTTP GET of the FluidNC firmware info, $I and
# $Config/Filename; USB ports are listed from sysfs, never opened (that
# would reset an ESP32 board). Connecting the bridge to a found board is
# a request of the bridge (printer/fluidnc/setup). With studio_access
# installed, every path of this component needs an administrator.
from __future__ import annotations
import os
import sys
from typing import TYPE_CHECKING, Any, Dict

from ..common import RequestType, WebRequest

if TYPE_CHECKING:
    from ..confighelper import ConfigHelper

# The component is a link into the API server checkout; the discovery
# module stays in this repository (link/fluidnc)
_HERE = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), 'fluidnc'))
import discover  # noqa: E402
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), 'studio'))
import firmware  # noqa: E402

PREFIX = '/server/studio_setup/'


class StudioSetup:
    def __init__(self, config: ConfigHelper) -> None:
        self.server = config.get_server()
        self.http_port = config.getint('fluidnc_http_port', 80)
        self.server.register_endpoint(PREFIX + 'scan', RequestType.GET,
                                      self._handle_scan)
        self.server.register_endpoint(PREFIX + 'probe', RequestType.GET,
                                      self._handle_probe)
        # The repository with the firmware sources (Unimo Core)
        repo = config.get('repo_path', os.path.dirname(os.path.dirname(
            _HERE)))
        data = config.get('data_path', '')
        if not data:
            try:
                data = self.server.get_app_args().get('data_path', '')
            except Exception:
                data = ''
        rec = os.path.join(data or os.path.expanduser('~/printer_data'),
                           'unimo_firmware.json')
        self.fw = firmware.FirmwareJob(repo, record_path=rec)
        for ep, rtype, cb in [
                ('serial_ids', RequestType.GET, self._handle_serial),
                ('dfu_list', RequestType.GET, self._handle_dfu),
                ('fw_build', RequestType.POST, self._handle_fw_build),
                ('fw_status', RequestType.GET, self._handle_fw_status),
                ('uart_probe', RequestType.GET, self._handle_uart_probe),
                ('fw_flash', RequestType.POST, self._handle_fw_flash)]:
            self.server.register_endpoint(PREFIX + ep, rtype, cb)

    async def _handle_scan(self, web_request: WebRequest) -> Dict[str, Any]:
        net = web_request.get_boolean('network', True)
        nets = discover.local_networks() if net else []
        boards = await discover.scan_network(nets, self.http_port) \
            if net else []
        return {'networks': [str(n) for n in nets], 'boards': boards,
                'usb': discover.scan_usb()}

    async def _handle_probe(self, web_request: WebRequest) -> Dict[str, Any]:
        host = web_request.get_str('host')
        port = web_request.get_int('port', self.http_port)
        if not discover.valid_host(host):
            raise self.server.error('Invalid address: %s' % (host,), 400)
        board = await discover.probe_host(host.strip(), port)
        return {'host': host, 'board': board}


    async def _handle_serial(self, web_request: WebRequest
                             ) -> Dict[str, Any]:
        return {'ids': firmware.serial_ids()}

    async def _handle_dfu(self, web_request: WebRequest) -> Dict[str, Any]:
        try:
            return {'devices': await self.fw.list_dfu()}
        except firmware.FirmwareError as e:
            raise self.server.error(str(e), 400)

    async def _handle_fw_build(self, web_request: WebRequest
                               ) -> Dict[str, Any]:
        try:
            self.fw.start_build(web_request.get_str('config'))
        except firmware.FirmwareError as e:
            raise self.server.error(str(e), 400)
        return self.fw.status()

    async def _handle_uart_probe(self, web_request: WebRequest
                                 ) -> Dict[str, Any]:
        # Read only: asks the chip bootloader for its id (no write)
        try:
            return {'text': await self.fw.probe_uart(
                web_request.get_str('port', ''))}
        except firmware.FirmwareError as e:
            raise self.server.error(str(e), 400)

    async def _handle_fw_status(self, web_request: WebRequest
                                ) -> Dict[str, Any]:
        return self.fw.status()

    async def _handle_fw_flash(self, web_request: WebRequest
                               ) -> Dict[str, Any]:
        try:
            self.fw.start_flash(web_request.get_boolean('confirm', False),
                                web_request.get_str('device', ''),
                                web_request.get_str('method', 'dfu'),
                                web_request.get_str('port', ''))
        except firmware.FirmwareError as e:
            raise self.server.error(str(e), 400)
        return self.fw.status()


def load_component(config: ConfigHelper) -> StudioSetup:
    return StudioSetup(config)
