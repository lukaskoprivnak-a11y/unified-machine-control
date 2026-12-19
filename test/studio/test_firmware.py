# -*- coding: utf-8 -*-
# Tests of the firmware helper of the setup wizard (no board, no build)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
#   python3 -m unittest discover -s test/studio -v
import asyncio, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, '..', '..')
sys.path.insert(0, os.path.join(REPO, 'link', 'studio'))
import firmware as F  # noqa: E402

_FOUND = ('Found DFU: [0483:df11] ver=2200, devnum=5, cfg=1, intf=0, '
          'path="1-1.2", alt=%d, name="%s", serial="206A32AA5030"\n')
DFU = ('dfu-util 0.11\n'
       + _FOUND % (1, '@Option Bytes   /0x1FF00000/01*128 e')
       + _FOUND % (0, '@Internal Flash   /0x08000000/16*128Kg')
       + 'Found Runtime: [1d6b:0002] ver=0000, devnum=1, cfg=1, intf=0, '
       'path="1", alt=0, name="UNKNOWN", serial="UNKNOWN"\n')


class FirmwareTest(unittest.TestCase):
    def test_parse_dfu_list(self):
        devs = F.parse_dfu_list(DFU)
        ids = [d['id'] for d in devs]
        self.assertIn('0483:df11', ids)
        self.assertEqual(ids.count('0483:df11'), 1)   # one device, 2 alt
        self.assertEqual(F.parse_dfu_list('nothing here'), [])

    def test_uart_helpers(self):
        w = F.uart_write_args('/t/k.bin', '/dev/ttyAMA0', '0x8000000')
        self.assertEqual(w[1:], ['-b', '115200', '-w', '/t/k.bin', '-S',
                                 '0x8000000', '/dev/ttyAMA0'])
        self.assertNotIn('-v', w)     # a read between writes breaks H7
        self.assertNotIn('-g', w)
        r = F.uart_read_args('/t/r.bin', '/dev/ttyAMA0', '0x8000000', 43464)
        self.assertEqual(r[1:], ['-b', '115200', '-r', '/t/r.bin', '-S',
                                 '0x8000000:43464', '/dev/ttyAMA0'])
        g = F.uart_go_args('/dev/ttyAMA0', '0x8000000')
        self.assertEqual(g[1:], ['-b', '115200', '-g', '0x8000000',
                                 '/dev/ttyAMA0'])
        self.assertEqual(F.uart_probe_args('')[1:],
                         ['-b', '115200', '/dev/ttyAMA0'])
        for bad in ('/etc/passwd', '/dev/ttyAMA0; rm -rf /', 'ttyAMA0',
                    '/dev/sda'):
            with self.assertRaises(F.FirmwareError):
                F.check_uart(bad)
        with self.assertRaises(F.FirmwareError):
            F.uart_write_args('/t/k.bin', '/dev/ttyAMA0', '0x8000000; x')

    def _fake_flash(self, wd, corrupt):
        # A stand-in for stm32flash: keeps a "chip" in a file, logs calls
        chip = os.path.join(wd, 'chip.bin')
        calls = os.path.join(wd, 'calls.txt')
        script = os.path.join(wd, 'stm32flash')
        with open(script, 'w') as f:
            f.write("""#!/usr/bin/env python3
import sys
a = sys.argv[1:]
open(%r, 'a').write(' '.join(a) + '\\n')
chip = %r
if '-w' in a:
    d = open(a[a.index('-w') + 1], 'rb').read()
    if %r:
        d = d[:256] + b'\\xff' * 32 + d[288:]
    open(chip, 'wb').write(d)
elif '-r' in a:
    open(a[a.index('-r') + 1], 'wb').write(open(chip, 'rb').read())
""" % (calls, chip, corrupt))
        os.chmod(script, 0o755)
        return script, calls

    def _run_uart(self, corrupt):
        with tempfile.TemporaryDirectory() as wd:
            script, calls = self._fake_flash(wd, corrupt)
            job = F.FirmwareJob(os.path.abspath(REPO), wd)
            os.makedirs(os.path.join(wd, 'out'))
            with open(job._bin(), 'wb') as f:
                f.write(bytes(range(256)) * 3)
            old = F.stm32flash_path
            F.stm32flash_path = lambda: script
            try:
                asyncio.run(job._flash_uart('/dev/ttyAMA0', '0x8000000'))
            finally:
                F.stm32flash_path = old
            with open(calls) as f:
                return job, f.read().splitlines()

    def test_uart_write_then_read_then_go(self):
        job, calls = self._run_uart(False)
        self.assertEqual(job.state, 'done', job.log)
        self.assertEqual(len(calls), 3)
        self.assertIn('-w', calls[0])
        self.assertNotIn('-v', calls[0])
        self.assertIn('-r', calls[1])
        self.assertIn('-g', calls[2])

    def test_uart_verify_failure_is_reported_and_not_started(self):
        job, calls = self._run_uart(True)
        self.assertEqual(job.state, 'error')
        self.assertIn('Verify failed at offset 0x100', job.log)
        self.assertEqual(len(calls), 2)       # no -g after a failed verify

    def test_probe_output(self):
        old = ('stm32flash 0.7\n\nUnknown/unsupported device (Device ID: '
               '0x483)\n')
        with self.assertRaises(F.FirmwareError) as c:
            F.check_probe_output(old, 1)
        self.assertIn('install-stm32flash', str(c.exception))
        self.assertEqual(F.parse_chip_id(old), '0x483')
        new = ('stm32flash 0.8\n\nVersion      : 0x31\n'
               'Device ID    : 0x0483 (STM32H72xxx/73xxx)\n')
        self.assertEqual(F.parse_chip_id(new), '0x483')
        self.assertEqual(F.check_probe_output(new, 0), new)
        with self.assertRaises(F.FirmwareError):
            F.check_probe_output('Failed to init device.\n', 1)

    def test_minimal_config_builds(self):
        # The wizard configs are minimal: needs olddefconfig before make
        if not any(os.access(os.path.join(d, 'arm-none-eabi-gcc'), os.X_OK)
                   for d in os.environ.get('PATH', '').split(os.pathsep)):
            self.skipTest('no arm-none-eabi-gcc')
        with tempfile.TemporaryDirectory() as wd:
            job = F.FirmwareJob(os.path.abspath(REPO), wd)
            job.config_path = F.resolve_config(
                job.repo, 'firmware-manta-m8p-v2-uart.config')
            asyncio.run(job._build())
            self.assertEqual(job.state, 'built', job.log[-600:])
            self.assertEqual(job.address, '0x8000000')

    def test_uart_config_has_no_bootloader(self):
        text = open(os.path.join(REPO, 'config',
                                 'firmware-manta-m8p-v2-uart.config')).read()
        self.assertEqual(F.flash_address(text), '0x8000000')
        self.assertIn('CONFIG_STM32_SERIAL_USART1=y', text)
        self.assertNotIn('USB_PA11_PA12=y', text)

    def test_uart_flash_needs_confirmation(self):
        job = F.FirmwareJob(REPO, tempfile.mkdtemp())
        with self.assertRaises(F.FirmwareError):
            job.start_flash(False, '', 'uart', '/dev/ttyAMA0')

    def test_flash_address(self):
        self.assertEqual(F.flash_address(
            open(os.path.join(REPO, 'config',
                              'firmware-manta-m8p-v2-usb.config')).read()),
            '0x8020000')
        self.assertEqual(F.flash_address(
            'CONFIG_FLASH_APPLICATION_ADDRESS=0x8008000\n'), '0x8008000')
        with self.assertRaises(F.FirmwareError):
            F.flash_address('CONFIG_X=y')

    def test_config_must_be_in_config_dir(self):
        p = F.resolve_config(REPO, 'firmware-manta-m8p-v2-usb.config')
        self.assertTrue(p.endswith('firmware-manta-m8p-v2-usb.config'))
        # a path in the name is cut to its basename and must still exist
        self.assertEqual(F.resolve_config(
            REPO, '../../etc/firmware-manta-m8p-v2-usb.config'), p)
        for bad in ('../Makefile', 'nonexistent.config', 'printer.cfg', ''):
            with self.assertRaises(F.FirmwareError):
                F.resolve_config(REPO, bad)

    def test_flash_needs_confirmation_and_a_build(self):
        async def run():
            job = F.FirmwareJob(REPO, tempfile.mkdtemp())
            with self.assertRaises(F.FirmwareError):
                job.start_flash(False, '')           # no confirm
            with self.assertRaises(F.FirmwareError):
                job.start_flash(True, '')            # nothing built
            job.state = 'built'
            with self.assertRaises(F.FirmwareError):
                job.start_flash('yes', '')           # only True counts
            os.makedirs(os.path.join(job.workdir, 'out'))
            binf = os.path.join(job.workdir, 'out', 'klipper.bin')
            with open(binf, 'w') as f:
                f.write('x')
            job.address = '0x8020000'
            with self.assertRaises(F.FirmwareError):
                job.start_flash(True, '0483:df11; rm -rf /')   # bad id
            self.assertEqual(job.state, 'built')     # nothing started
        asyncio.run(run())

    def test_serial_ids(self):
        d = tempfile.mkdtemp()
        open(os.path.join(d, 'usb-Klipper_stm32h723xx_X-if00'), 'w').close()
        self.assertEqual(F.serial_ids(d), ['usb-Klipper_stm32h723xx_X-if00'])
        self.assertEqual(F.serial_ids(d + '/none'), [])

    def test_progress_from_output(self):
        # compile: counts compiler lines, never reaches 100 by itself
        self.assertEqual(F.progress_from_line('compile', 'make: x', 3), None)
        a = F.progress_from_line('compile', '  Compiling out/src/a.o', 10)
        b = F.progress_from_line('compile', '  Linking out/klipper.elf', 500)
        self.assertTrue(12 < a < b <= 98)
        # write: stm32flash and dfu-util percentages map to 10..60
        self.assertEqual(F.progress_from_line(
            'write', 'Wrote address 0x08020000 (50.00%)', 1), 35)
        self.assertEqual(F.progress_from_line(
            'write', 'Download   [====]  100%   43000 bytes', 1), 60)
        self.assertEqual(F.progress_from_line(
            'verify', 'Read address 0x08020000 (100.00%)', 1), 85)
        self.assertEqual(F.progress_from_line('write', 'no percent', 1), None)
        self.assertEqual(F.progress_from_line('', 'Wrote (50.00%)', 1), None)


if __name__ == '__main__':
    unittest.main()
