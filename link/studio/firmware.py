# -*- coding: utf-8 -*-
# Firmware build and USB DFU write for the setup wizard of Unimo Studio
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# No API server types here, so the module is unit tested without one
# (test/studio/test_firmware.py). Safety rules:
#   - building only compiles into a private output folder,
#   - writing to a board needs confirm=True in the call (the interface
#     asks the user first) and an existing build, and never runs a shell:
#     arguments are checked and passed as a list,
#   - nothing here moves a machine or touches a running MCU.
import asyncio
import os
import re
import shutil
import tempfile
from typing import Any, Dict, List, Optional

USB_ID_RE = re.compile(r'^[0-9a-fA-F]{4}:[0-9a-fA-F]{4}$')
CONFIG_RE = re.compile(r'^[\w.+-]+\.config$')
ADDR_RE = re.compile(r'^CONFIG_FLASH_APPLICATION_ADDRESS=(0x[0-9a-fA-F]+)',
                     re.M)
DFU_RE = re.compile(r'Found (?:DFU|Runtime): \[([0-9a-fA-F]{4}:[0-9a-fA-F]{4})\]'
                    r'.*?alt=(\d+).*?name="([^"]*)"(?:, serial="([^"]*)")?')
DEFAULT_DFU_ID = '0483:df11'
# Serial port of the STM32 ROM bootloader (stm32flash), checked before use
UART_RE = re.compile(r'^/dev/(?:tty(?:AMA|S|USB|ACM)\d+'
                     r'|serial/by-id/[\w.:+-]+)$')
DEFAULT_UART = '/dev/ttyAMA0'
UART_BAUD = 115200       # the ROM bootloader link, not the Klipper baud


class FirmwareError(Exception):
    pass


def parse_dfu_list(text: str) -> List[Dict[str, Any]]:
    # "Found DFU: [0483:df11] ver=2200, devnum=5, cfg=1, intf=0, path=..,
    #  alt=0, name="@Internal Flash ...", serial="206A32..."
    out: List[Dict[str, Any]] = []
    seen = set()
    for line in text.splitlines():
        m = DFU_RE.search(line)
        if not m:
            continue
        key = (m.group(1).lower(), m.group(4) or '')
        if key in seen:
            continue
        seen.add(key)
        out.append({'id': m.group(1).lower(), 'serial': m.group(4) or '',
                    'name': (m.group(3) or '').strip()})
    return out


START_RE = re.compile(r'^CONFIG_STM32_FLASH_START_([0-9A-Fa-f]+)=y', re.M)


def flash_address(config_text: str) -> str:
    # A finished build has CONFIG_FLASH_APPLICATION_ADDRESS (kconfig adds
    # it); a bare defconfig only has the STM32 start choice (offset from
    # 0x08000000)
    m = ADDR_RE.search(config_text)
    if m:
        return m.group(1)
    m = START_RE.search(config_text)
    if m:
        return '0x%X' % (0x08000000 + int(m.group(1), 16))
    if not m:
        raise FirmwareError('CONFIG_FLASH_APPLICATION_ADDRESS not found in '
                            'the firmware config')
    return m.group(1)


def check_uart(port: str) -> str:
    port = port or DEFAULT_UART
    if not UART_RE.match(port):
        raise FirmwareError('Invalid serial port: %s' % (port,))
    return port


def stm32flash_path() -> str:
    # The distribution package (0.7) does not know the STM32H72x (0x483);
    # scripts/install-stm32flash.sh puts a newer build into /usr/local/bin
    for cand in ('/usr/local/bin/stm32flash',
                 os.path.expanduser('~/.local/bin/stm32flash')):
        if os.access(cand, os.X_OK):
            return cand
    return shutil.which('stm32flash') or ''


def parse_chip_id(text: str) -> str:
    # 'Device ID : 0x0483 (STM32H72xxx/73xxx)' or, with an old stm32flash,
    # 'Unknown/unsupported device (Device ID: 0x483)'
    m = re.search(r'Device ID\s*:?\s*(0x[0-9a-fA-F]+)', text)
    return m.group(1).lower().replace('0x0', '0x', 1) if m else ''


def check_probe_output(text: str, returncode: int) -> str:
    # Success = the chip answered and this stm32flash knows the chip
    cid = parse_chip_id(text)
    if 'unsupported device' in text.lower() or 'unknown/unsupp' in \
            text.lower():
        raise FirmwareError(
            'The chip answers (id %s) but this stm32flash does not know '
            'it. Run scripts/install-stm32flash.sh (newer build).' % (
                cid or '?'))
    if returncode != 0 or not cid:
        raise FirmwareError(text.strip()[-400:] or 'stm32flash failed')
    return text


def _check_addr(address: str) -> str:
    if not re.match(r'^0x[0-9a-fA-F]+$', address):
        raise FirmwareError('Invalid flash address: %s' % (address,))
    return address


def uart_write_args(binary: str, port: str, address: str) -> List[str]:
    # Erase + write only. No -v and no -g: the ROM bootloader of the
    # STM32H7 loses the first 32 bytes of the next 256 B block after a
    # read (confirmed by ST), so nothing may be read between the writes.
    return [stm32flash_path() or 'stm32flash', '-b', str(UART_BAUD),
            '-w', binary, '-S', _check_addr(address), check_uart(port)]


def uart_read_args(out_file: str, port: str, address: str,
                   length: int) -> List[str]:
    # Read back after ALL blocks are written (verified separately)
    return [stm32flash_path() or 'stm32flash', '-b', str(UART_BAUD),
            '-r', out_file, '-S', '%s:%d' % (_check_addr(address), length),
            check_uart(port)]


def uart_go_args(port: str, address: str) -> List[str]:
    return [stm32flash_path() or 'stm32flash', '-b', str(UART_BAUD),
            '-g', _check_addr(address), check_uart(port)]


def uart_probe_args(port: str) -> List[str]:
    # No -w / -r: only asks the ROM bootloader for its chip id
    return [stm32flash_path() or 'stm32flash', '-b', str(UART_BAUD),
            check_uart(port)]


# Phases shown by the wizard as a progress bar (instead of command output)
PHASES = ('prepare', 'compile', 'write', 'verify', 'start')
COMPILE_EST = 110     # compiler lines of a typical STM32 build


def progress_from_line(phase: str, line: str, count: int) -> Optional[int]:
    """Progress 0..100 of the whole step for one output line, or None"""
    if phase == 'compile':
        if line.lstrip().startswith(('Compiling', 'Linking', 'Preprocessing',
                                     'Creating', 'Version')):
            return 12 + min(86, int(count * 86 / COMPILE_EST))
        return None
    m = re.search(r'\((\d{1,3}(?:\.\d+)?)%\)|(\d{1,3})%', line)
    if m is None:
        return None
    pct = min(100.0, float(m.group(1) or m.group(2)))
    if phase == 'write':
        return int(10 + pct * 0.5)
    if phase == 'verify':
        return int(60 + pct * 0.25)
    return None


def resolve_config(repo: str, rel: str) -> str:
    # Only files in <repo>/config with a *.config name
    base = os.path.realpath(os.path.join(repo, 'config'))
    path = os.path.realpath(os.path.join(base, os.path.basename(rel)))
    if not CONFIG_RE.match(os.path.basename(rel)) \
            or os.path.dirname(path) != base or not os.path.isfile(path):
        raise FirmwareError('Unknown firmware config: %s' % (rel,))
    return path


def serial_ids(root: str = '/dev/serial/by-id') -> List[str]:
    try:
        return sorted(os.listdir(root))
    except OSError:
        return []


def serial_path(name: str, root: str = '/dev/serial/by-id') -> str:
    return os.path.join(root, name)


class FirmwareJob:
    def __init__(self, repo: str, workdir: Optional[str] = None,
                 record_path: str = '') -> None:
        self.repo = repo
        # where the identity of a written firmware is recorded (fwid.py)
        self.record_path = record_path
        self.workdir = workdir or os.path.join(tempfile.gettempdir(),
                                               'unimo-fw-build')
        self.state = 'idle'       # idle building built flashing done error
        self.log = ''
        self.progress = 0
        self.phase = ''
        self._lines = 0
        self.config_path = ''
        self.address = ''
        self.task: Optional[asyncio.Task] = None

    def status(self) -> Dict[str, Any]:
        return {'state': self.state, 'log': self.log[-4000:],
                'progress': self.progress, 'address': self.address,
                'phase': self.phase}

    def _record(self) -> None:
        # a successful write: remember which firmware source it was
        try:
            import fwid
            fwid.write_record(self.record_path, self.repo)
        except Exception:  # noqa: BLE001 - never fails a write
            pass

    def _busy(self) -> bool:
        return self.state in ('building', 'flashing')

    def _bin(self) -> str:
        return os.path.join(self.workdir, 'out', 'klipper.bin')

    async def _run(self, args: List[str], cwd: str) -> int:
        self._lines = 0
        proc = await asyncio.create_subprocess_exec(
            *args, cwd=cwd, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT)
        assert proc.stdout is not None
        while True:
            line = await proc.stdout.readline()
            if not line:
                break
            text = line.decode(errors='replace')
            self.log = (self.log + text)[-8000:]
            self._lines += 1
            # stm32flash and dfu-util print progress with carriage returns
            for part in re.split(r'[\r\n]', text):
                p = progress_from_line(self.phase, part, self._lines)
                if p is not None and p >= self.progress:
                    self.progress = p
        return await proc.wait()

    async def list_dfu(self) -> List[Dict[str, Any]]:
        if not shutil.which('dfu-util'):
            raise FirmwareError('dfu-util is not installed')
        proc = await asyncio.create_subprocess_exec(
            'dfu-util', '-l', stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT)
        out, _ = await asyncio.wait_for(proc.communicate(), 15)
        return parse_dfu_list(out.decode(errors='replace'))

    async def probe_uart(self, port: str) -> str:
        # Read only: the chip answers with its id when BOOT0 was high at
        # the reset
        if not stm32flash_path():
            raise FirmwareError('stm32flash is not installed')
        proc = await asyncio.create_subprocess_exec(
            *uart_probe_args(port), stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT)
        try:
            out, _ = await asyncio.wait_for(proc.communicate(), 20)
        except asyncio.TimeoutError:
            proc.kill()
            raise FirmwareError('stm32flash did not answer in 20 s')
        return check_probe_output(out.decode(errors='replace'),
                                  proc.returncode)

    def start_build(self, config_rel: str) -> None:
        if self._busy():
            raise FirmwareError('Another build or write is running')
        self.config_path = resolve_config(self.repo, config_rel)
        self.state = 'building'
        self.log = ''
        self.progress = 3
        self.phase = 'prepare'
        self.task = asyncio.ensure_future(self._build())

    async def _build(self) -> None:
        try:
            os.makedirs(os.path.join(self.workdir, 'out'), exist_ok=True)
            cfg = os.path.join(self.workdir, 'build.config')
            shutil.copyfile(self.config_path, cfg)
            # The wizard configs are minimal: expand them first (adds
            # CONFIG_BOARD_DIRECTORY etc., else src/Makefile is read twice)
            rc = await self._run(['make', 'olddefconfig',
                                  'KCONFIG_CONFIG=' + cfg,
                                  'OUT=' + os.path.join(self.workdir, 'out')
                                  + '/'], self.repo)
            if rc != 0:
                raise FirmwareError('olddefconfig failed (exit %s)' % (rc,))
            self.log += 'make clean\n'
            rc = await self._run(['make', 'clean', 'KCONFIG_CONFIG=' + cfg,
                                  'OUT=' + os.path.join(self.workdir, 'out')
                                  + '/'], self.repo)
            self.progress = 12
            self.phase = 'compile'
            rc = await self._run(['make', '-j2', 'KCONFIG_CONFIG=' + cfg,
                                  'OUT=' + os.path.join(self.workdir, 'out')
                                  + '/'], self.repo)
            if rc != 0 or not os.path.isfile(self._bin()):
                raise FirmwareError('Build failed (exit %s)' % (rc,))
            with open(cfg, encoding='utf-8', errors='replace') as f:
                self.address = flash_address(f.read())
            self.progress = 100
            self.phase = ''
            self.state = 'built'
        except Exception as e:  # noqa: BLE001 - reported to the user
            self.state = 'error'
            self.log += '\n' + str(e)

    def start_flash(self, confirm: bool, usb_id: str,
                    method: str = 'dfu', port: str = '') -> None:
        if confirm is not True:
            raise FirmwareError('Writing to the board needs an explicit '
                                'confirmation')
        if self._busy():
            raise FirmwareError('Another build or write is running')
        if self.state not in ('built', 'done', 'error') \
                or not os.path.isfile(self._bin()) or not self.address:
            raise FirmwareError('Compile the firmware first')
        if method == 'uart':
            check_uart(port)
            _check_addr(self.address)
            if not stm32flash_path():
                raise FirmwareError('stm32flash is not installed')
            self.state = 'flashing'
            self.log = ''
            self.progress = 10
            self.phase = 'write'
            self.task = asyncio.ensure_future(
                self._flash_uart(port, self.address))
            return
        if method != 'dfu':
            raise FirmwareError('Unknown write method: %s' % (method,))
        usb_id = usb_id or DEFAULT_DFU_ID
        if not USB_ID_RE.match(usb_id):
            raise FirmwareError('Invalid USB id: %s' % (usb_id,))
        if not shutil.which('dfu-util'):
            raise FirmwareError('dfu-util is not installed')
        self.state = 'flashing'
        self.log = ''
        self.progress = 10
        self.phase = 'write'
        self.task = asyncio.ensure_future(self._flash(usb_id))

    async def _flash_uart(self, port: str, address: str) -> None:
        # write all -> read all back and compare -> start
        try:
            binary = self._bin()
            rb = os.path.join(self.workdir, 'readback.bin')
            if os.path.exists(rb):
                os.remove(rb)
            self.log = '== write ==\n'
            rc = await self._run(uart_write_args(binary, port, address),
                                 self.workdir)
            if rc != 0:
                raise FirmwareError('Write failed (exit %s)' % (rc,))
            self.progress = 60
            self.phase = 'verify'
            self.log += '== read back and compare ==\n'
            with open(binary, 'rb') as f:
                want = f.read()
            rc = await self._run(uart_read_args(rb, port, address,
                                                len(want)), self.workdir)
            if rc != 0 or not os.path.isfile(rb):
                raise FirmwareError('Read back failed (exit %s)' % (rc,))
            with open(rb, 'rb') as f:
                got = f.read()
            if got[:len(want)] != want:
                bad = next(i for i in range(len(want))
                           if i >= len(got) or got[i] != want[i])
                raise FirmwareError(
                    'Verify failed at offset 0x%x: wrote 0x%02x, read '
                    '%s' % (bad, want[bad], 'nothing' if bad >= len(got)
                            else '0x%02x' % got[bad]))
            self.log += 'Verified %d bytes\n== start ==\n' % (len(want),)
            self.progress = 90
            self.phase = 'start'
            rc = await self._run(uart_go_args(port, address), self.workdir)
            if rc != 0:
                raise FirmwareError('Start failed (exit %s)' % (rc,))
            self.progress = 100
            self.phase = ''
            self._record()
            self.state = 'done'
        except Exception as e:  # noqa: BLE001
            self.state = 'error'
            self.log += '\n' + str(e)

    async def _flash_args(self, args: List[str]) -> None:
        try:
            rc = await self._run(args, self.workdir)
            if rc != 0:
                raise FirmwareError('%s failed (exit %s)' % (args[0], rc))
            self.progress = 100
            self.phase = ''
            self._record()
            self.state = 'done'
        except Exception as e:  # noqa: BLE001
            self.state = 'error'
            self.log += '\n' + str(e)

    async def _flash(self, usb_id: str) -> None:
        try:
            rc = await self._run(
                ['dfu-util', '-a', '0', '-d', usb_id, '-s',
                 self.address + ':leave', '-D', self._bin()], self.workdir)
            if rc != 0:
                raise FirmwareError('dfu-util failed (exit %s)' % (rc,))
            self.progress = 100
            self.phase = ''
            self._record()
            self.state = 'done'
        except Exception as e:  # noqa: BLE001
            self.state = 'error'
            self.log += '\n' + str(e)
