# Tests of the firmware helper of the setup wizard (no board, no build)
#
# Copyright (C) 2026  LuKo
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
        self.assertEqual(
            F.uart_flash_args('/t/k.bin', '/dev/ttyAMA0', '0x8000000'),
            F.uart_flash_args('/t/k.bin', '/dev/ttyAMA0', '0x8000000')[:1]
            + ['-b', '115200', '-w', '/t/k.bin', '-v',
               '-S', '0x8000000', '-g', '0x8000000', '/dev/ttyAMA0'])
        self.assertEqual(F.uart_probe_args('')[1:],
                         ['-b', '115200', '/dev/ttyAMA0'])
        self.assertTrue(os.path.basename(F.uart_probe_args('')[0])
                        .startswith('stm32flash'))
        for bad in ('/etc/passwd', '/dev/ttyAMA0; rm -rf /', 'ttyAMA0',
                    '/dev/sda'):
            with self.assertRaises(F.FirmwareError):
                F.check_uart(bad)
        with self.assertRaises(F.FirmwareError):
            F.uart_flash_args('/t/k.bin', '/dev/ttyAMA0', '0x8000000; x')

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


if __name__ == '__main__':
    unittest.main()
