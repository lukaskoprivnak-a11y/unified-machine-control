# -*- coding: utf-8 -*-
# Tests of the FluidNC bridge against the FluidNC emulator
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# No board, no API server: the test talks to the bridge over its unix
# socket the way the API server does. Standard library only:
#   python3 -m unittest discover -s test/fluidnc -v
import asyncio, json, os, shutil, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'link', 'fluidnc'))
import bridge as B  # noqa: E402
import discover as D  # noqa: E402
import emulator as E  # noqa: E402
import grbl  # noqa: E402
import program  # noqa: E402


class CoreClient:
    """Speaks to the bridge like the API server speaks to the core."""

    def __init__(self, path):
        self.path = path
        self.next = 1
        self.pending = {}
        self.output = []
        self.status = {}

    async def open(self):
        self.reader, self.writer = await asyncio.open_unix_connection(
            self.path)
        self.task = asyncio.ensure_future(self.read_loop())

    async def read_loop(self):
        buf = b''
        while True:
            data = await self.reader.read(4096)
            if not data:
                return
            buf += data
            while b'\x03' in buf:
                raw, buf = buf.split(b'\x03', 1)
                msg = json.loads(raw)
                if 'id' in msg and msg['id'] in self.pending:
                    self.pending.pop(msg['id']).set_result(msg)
                elif msg.get('method') == 'process_gcode_response':
                    self.output.append(msg['params']['response'])
                elif msg.get('method') == 'process_status_update':
                    for k, v in msg['params']['status'].items():
                        self.status.setdefault(k, {}).update(v)

    async def call(self, method, params=None, timeout=60.):
        rid = self.next
        self.next += 1
        fut = asyncio.get_running_loop().create_future()
        self.pending[rid] = fut
        self.writer.write(json.dumps({'id': rid, 'method': method,
                                      'params': params or {}}).encode()
                          + b'\x03')
        msg = await asyncio.wait_for(fut, timeout)
        if 'error' in msg:
            raise RuntimeError(msg['error']['message'])
        return msg['result']

    async def gcode(self, script, timeout=60.):
        return await self.call('gcode/script', {'script': script}, timeout)

    async def close(self):
        self.task.cancel()
        self.writer.close()


class BridgeTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.mkdtemp(prefix='fluidnc-test-')
        self.gcodes = os.path.join(self.tmp, 'gcodes')
        os.makedirs(self.gcodes)
        self.emu = E.Emulator().start()
        self.cfg = {'host': '127.0.0.1',
                    'telnet_port': str(self.emu.telnet_port),
                    'http_port': str(self.emu.http_port),
                    'machine_type': 'plasma', 'gcode_dir': self.gcodes,
                    'backup_dir': os.path.join(self.tmp, 'backups'),
                    'touch_offset': '1.5', 'touch_feed': '1200'}
        self.bridge = B.Bridge(self.cfg)
        self.sock = os.path.join(self.tmp, 'core.sock')
        self.task = asyncio.ensure_future(self.bridge.run(self.sock))
        for _ in range(100):
            if os.path.exists(self.sock):
                break
            await asyncio.sleep(0.05)
        self.c = CoreClient(self.sock)
        await self.c.open()
        await self.c.call('gcode/subscribe_output', {
            'response_template': {'method': 'process_gcode_response'}})
        res = await self.c.call('objects/subscribe', {
            'objects': {o: None for o in (await self.c.call(
                'objects/list'))['objects']},
            'response_template': {'method': 'process_status_update'}})
        self.c.status = res['status']
        await self.until(lambda: self.st('webhooks')['state'] == 'ready'
                         and self.bridge.axes_cfg)

    async def asyncTearDown(self):
        await self.c.close()
        self.task.cancel()
        try:
            await self.task
        except (asyncio.CancelledError, Exception):
            pass
        self.emu.stop()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def st(self, name):
        return self.c.status.get(name, {})

    async def until(self, fn, timeout=15., msg=''):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            try:
                if fn():
                    return
            except (KeyError, TypeError, IndexError):
                pass
            await asyncio.sleep(0.05)
        self.fail('timeout: %s %s' % (msg, json.dumps(
            {k: self.c.status.get(k) for k in ('webhooks', 'cnc_safety',
                                              'cnc_motion', 'print_stats')})))

    async def home(self):
        await self.c.gcode('G28')
        await self.until(lambda: self.st('toolhead')['homed_axes'] == 'xyz')
        await self.until(lambda: self.st('cnc_safety')['state'] == 'ok')

    def pos(self):
        return self.st('toolhead')['position']

    # -------------------------------------------------------------- tests
    async def test_startup_needs_homing_then_home(self):
        info = await self.c.call('info')
        self.assertEqual(info['state'], 'ready')
        self.assertEqual(self.st('machine')['backend'], 'fluidnc')
        self.assertFalse(self.st('machine')['features']['thc'])
        self.assertEqual(self.st('cnc_safety')['state'], 'needs_homing')
        self.assertEqual(self.st('toolhead')['axis_maximum'][:3],
                         [1500., 3000., 0.])
        # G-code before homing is refused by the board
        with self.assertRaises(RuntimeError):
            await self.c.gcode('G0 X10')
        await self.home()
        self.assertTrue(self.st('machine')['fluidnc']['version'])

    async def test_jog_steps_and_continuous(self):
        await self.home()
        await self.c.gcode('CNC_JOG X=20 Y=10 F=6000')
        await self.until(lambda: abs(self.pos()[0] - 20.) < 1e-3
                         and abs(self.pos()[1] - 10.) < 1e-3)
        await self.until(lambda: self.st('cnc_motion')['state'] == 'idle')
        # Continuous jog runs while keep-alives arrive, stops without them
        await self.c.gcode('CNC_JOG_START AXIS=X DIR=1 F=3000')
        for _ in range(8):
            await asyncio.sleep(0.1)
            await self.c.gcode('CNC_JOG_KEEPALIVE')
        await self.until(lambda: self.st('cnc_motion')['state'] == 'jog')
        await self.until(lambda: self.st('cnc_motion')['state'] == 'idle',
                         5.)
        x = self.pos()[0]
        self.assertGreater(x, 25.)
        self.assertLess(x, 200.)
        # A jog beyond the travel is refused
        with self.assertRaises(RuntimeError):
            await self.c.gcode('CNC_JOG X=-500 F=3000')

    async def test_work_offsets_and_overrides(self):
        await self.home()
        await self.c.gcode('G90\nG0 X100 Y200\nM400')
        await self.c.gcode('G10 L20 P0 X0 Y0')
        await self.until(lambda: self.st('cnc_coords')['wcs']['G54'][:2]
                         == [100., 200.])
        await self.until(lambda: self.st('gcode_move')['gcode_position'][:2]
                         == [0., 0.])
        await self.c.gcode('G55\nG10 L2 P2 X10 Y20')
        await self.until(lambda: self.st('cnc_coords')['active'] == 'G55'
                         and self.st('cnc_coords')['wcs']['G55'][:2]
                         == [10., 20.])
        await self.c.gcode('G54')
        await self.c.gcode('M220 S137')
        await self.until(lambda: self.st('cnc_motion')['feed_override']
                         == 137)
        await self.c.gcode('M220 S60')
        await self.until(lambda: self.st('cnc_motion')['feed_override']
                         == 60)
        await self.c.gcode('CNC_RAPID_OVERRIDE S=30')
        await self.until(lambda: self.st('cnc_motion')['rapid_override']
                         == 25)
        await self.c.gcode('M220 S100\nCNC_RAPID_OVERRIDE S=100')
        await self.until(lambda: self.st('cnc_motion')['feed_override']
                         == 100)

    async def test_touch_off_and_probe(self):
        await self.home()
        await self.c.gcode('TOUCH_OFF')
        r = self.st('cnc_probe')
        await self.until(lambda: self.st('cnc_probe')['probe_count'] == 1,
                         msg=str(self.st('cnc_probe'))
                         + str(self.c.output[-8:]))
        self.assertTrue(self.st('cnc_probe')['last_result']['success'])
        # Sheet at machine Z -60: work Z of the contact = touch_offset
        await self.until(lambda: abs(self.st('gcode_move')['homing_origin']
                                     [2] - (-61.5)) < 1e-3, msg=str(r))
        await self.until(lambda: abs(self.pos()[2] - (-55.)) < 1e-3)
        # Probing into air fails with a clear error
        self.emu.machine.sheet_z = -99.5
        await self.c.gcode('G90\nG0 Z0\nM400')
        with self.assertRaises(RuntimeError) as cm:
            await self.c.gcode('G91\nG38.2 Z-20 F1200\nG90')
        self.assertIn('contact', str(cm.exception))

    async def write_prog(self, name, text):
        with open(os.path.join(self.gcodes, name), 'w') as f:
            f.write(text)

    async def test_program_runs_on_the_board(self):
        await self.home()
        await self.write_prog('part.nc', 'G90 G21\nG0 X10 Y10\nM3\n'
                              'G1 X60 Y10 F3000\nG2 X60 Y40 I0 J15\n'
                              'G1 X10 Y40\nM5\nG0 X0 Y0\nM30\n')
        await self.c.gcode('SDCARD_PRINT_FILE FILENAME="part.nc"')
        self.assertIn('part.nc', self.emu.machine.sd)
        await self.until(lambda: self.st('print_stats')['state']
                         == 'printing')
        await self.until(lambda: self.st('cnc_tool torch')['output'])
        await self.c.gcode('CNC_HOLD')
        await self.until(lambda: self.st('print_stats')['state']
                         == 'paused')
        held = list(self.pos())
        await asyncio.sleep(0.4)
        self.assertEqual(self.pos(), held)
        await self.c.gcode('CNC_RESUME')
        await self.until(lambda: self.st('print_stats')['state']
                         == 'complete', 30.)
        self.assertEqual(self.st('virtual_sdcard')['progress'], 1.)
        self.assertEqual(self.st('cnc_tool torch')['pierce_count'], 1)
        # Same file again: not uploaded twice (same size on the board)
        self.emu.machine.sd['part.nc'] += b''
        await self.c.gcode('SDCARD_PRINT_FILE FILENAME="part.nc"')
        await self.until(lambda: self.st('print_stats')['state']
                         == 'printing')
        await self.c.gcode('CNC_STOP')
        await self.until(lambda: self.st('print_stats')['state']
                         == 'cancelled')
        # Stopped in a hold: no ALARM:3, the position stays valid
        await self.until(lambda: self.st('cnc_safety')['state'] == 'ok')
        self.assertEqual(self.st('toolhead')['homed_axes'], 'xyz')

    async def test_program_check_refuses_out_of_travel(self):
        await self.home()
        await self.write_prog('big.nc', 'G90\nG0 X10 Y10\nM3\n'
                              'G1 X2000 F3000\nM5\nG41\n')
        with self.assertRaises(RuntimeError) as cm:
            await self.c.gcode('SDCARD_PRINT_FILE FILENAME="big.nc"')
        self.assertIn('outside the machine travel', str(cm.exception))
        q = await self.c.call('objects/query',
                              {'objects': {'cnc_program': None}})
        lc = q['status']['cnc_program']['last_check']
        self.assertFalse(lc['ok'])
        self.assertTrue(any('G41' in e for e in lc['errors']))
        self.assertNotIn('big.nc', self.emu.machine.sd)
        await self.write_prog('ok.nc', 'G0 X10 Y10\nM3\nG1 X110 F6000\n'
                              'M5\n')
        await self.c.gcode('CNC_CHECK FILENAME=ok.nc')
        await self.until(lambda: self.st('cnc_program')['last_check']['ok'])
        self.assertEqual(self.st('cnc_program')['last_check']['stats']
                         ['cut_mm'], 100.)

    async def test_commands_refused(self):
        with self.assertRaises(RuntimeError) as cm:
            await self.c.gcode('SHEET_MAP_ON')
        self.assertIn('not available with FluidNC', str(cm.exception))
        with self.assertRaises(RuntimeError) as cm:
            await self.c.gcode('$CD=other.yaml')
        self.assertIn('FLUIDNC_RAW', str(cm.exception))
        # Read-only $ commands and the raw admin command pass
        await self.c.gcode('$I')
        self.assertTrue(any('FluidNC' in x for x in self.c.output))
        await self.c.gcode('FLUIDNC_RAW CMD="$G"')

    async def test_homing_refused_without_limit_switches(self):
        # Motor sections with a homing cycle but no limit pin: $H would
        # drive the axis to the end of its travel
        saved = self.bridge.axes_cfg
        self.bridge.axes_cfg = {'must_home': True, 'axes': {
            'x': dict(saved['axes'].get('x', {}), homing_cycle=2,
                      motors=2, limit_pins=0),
            'z': dict(saved['axes'].get('z', {}), homing_cycle=1,
                      motors=1, limit_pins=1)}}
        try:
            with self.assertRaises(RuntimeError) as cm:
                await self.c.gcode('G28')
            self.assertIn('Homing refused: axis X', str(cm.exception))
            self.assertNotIn('Z', str(cm.exception).split(' has ')[0])
            m = (await self.c.call('objects/query', {
                'objects': {'machine': None}}))['status']['machine']
            self.assertIn('axis X', m['fluidnc']['homing_block'])
            self.assertFalse(m['fluidnc']['homed'])
            # Switches wired but every homing cycle off (sensorless tests)
            self.bridge.axes_cfg = {'must_home': False, 'axes': {
                'x': dict(saved['axes'].get('x', {}), homing_cycle=-1,
                          motors=2, limit_pins=2)}}
            with self.assertRaises(RuntimeError) as cm:
                await self.c.gcode('G28')
            self.assertIn('no axis has a homing cycle', str(cm.exception))
        finally:
            self.bridge.axes_cfg = saved

    async def test_config_read_and_write_with_backup(self):
        r = await self.c.call('fluidnc/config_read')
        self.assertEqual(r['filename'], 'config.yaml')
        self.assertIn('max_travel_mm: 1500', r['text'])
        new = r['text'].replace('max_travel_mm: 1500', 'max_travel_mm: 1400')
        with self.assertRaises(RuntimeError):
            await self.c.call('fluidnc/config_write', {'text': 'oops: 1'})
        w = await self.c.call('fluidnc/config_write', {'text': new})
        self.assertTrue(os.path.exists(w['backup']))
        with open(w['backup']) as f:
            self.assertIn('max_travel_mm: 1500', f.read())
        self.assertIn(b'max_travel_mm: 1400',
                      self.emu.machine.localfs['config.yaml'])

    async def test_silent_board_is_dropped_and_reconnected(self):
        # WiFi of the board gone without a TCP reset: nothing answers
        self.bridge.client.stale = 1.0
        self.emu.machine.mute = True
        await self.until(lambda: not self.bridge.link_ok, timeout=10.,
                         msg='silence not noticed')
        await self.until(lambda: self.st('machine')['fluidnc']['connected']
                         is False, timeout=5., msg='status not reported')
        self.emu.machine.mute = False
        await self.until(lambda: self.bridge.link_ok
                         and self.st('webhooks')['state'] == 'ready',
                         timeout=20., msg='no reconnect')
        self.assertTrue(self.st('machine')['fluidnc']['connected'])

    async def test_restart_board_reads_the_new_config(self):
        r = await self.c.call('fluidnc/config_read')
        new = r['text'].replace('max_travel_mm: 1500', 'max_travel_mm: 1400')
        await self.c.call('fluidnc/config_write', {'text': new})
        self.assertEqual(self.emu.machine.cfg['axes']['x']['max_travel_mm'],
                         1500.)
        await self.c.call('fluidnc/restart_board')
        await self.until(lambda: self.emu.machine.restarts == 1)
        await self.until(lambda: not self.bridge.link_ok, msg='link drop')
        # The old axes stay until the bridge has read the new config
        await self.until(lambda: self.bridge.link_ok
                         and self.st('toolhead')['axis_maximum'][0] == 1400.,
                         timeout=20., msg='reconnect with the new axes')
        self.assertEqual(self.emu.machine.cfg['axes']['x']['max_travel_mm'],
                         1400.)
        # Refused while a job would be running
        self.bridge.job_state = 'printing'
        with self.assertRaises(RuntimeError):
            await self.c.call('fluidnc/restart_board')
        self.bridge.job_state = 'standby'

    async def test_setup_changes_the_bridge_config(self):
        path = os.path.join(self.tmp, 'fluidnc.cfg')
        with open(path, 'w') as f:
            f.write('# bridge\n[fluidnc]\nhost: 10.0.0.9\n'
                    'machine_type: plasma\n')
        self.bridge.cfg['config_path'] = path
        calls = []
        self.bridge.reexec = lambda: calls.append(1)
        with self.assertRaises(RuntimeError):
            await self.c.call('fluidnc/setup', {'host': 'bad host;rm'})
        with self.assertRaises(RuntimeError):
            await self.c.call('fluidnc/setup', {'machine_type': 'printer'})
        r = await self.c.call('fluidnc/setup', {'host': '192.168.7.7',
                                                'machine_type': 'mill'})
        self.assertTrue(r['changed'])
        with open(path) as f:
            text = f.read()
        self.assertIn('host: 192.168.7.7', text)
        self.assertIn('machine_type: mill', text)
        self.assertIn('# bridge', text)
        await self.until(lambda: calls, msg='bridge restart')

    async def test_discover_finds_the_emulator(self):
        b = await D.probe_host('127.0.0.1', self.emu.http_port)
        self.assertIsNotNone(b)
        self.assertEqual(b['machine'], 'Unimo emulator plasma')
        self.assertEqual(b['config'], 'config.yaml')
        self.assertIn('emu', b['version'])
        # Nothing on the telnet port answers like FluidNC over HTTP
        self.assertIsNone(await D.probe_host('127.0.0.1',
                                             self.emu.telnet_port))

    async def test_link_loss_keeps_the_job_running(self):
        await self.home()
        await self.write_prog('long.nc', 'G0 X10 Y10\nM3\n'
                              + 'G1 X400 F6000\nG1 X10\n' * 3 + 'M5\n')
        await self.c.gcode('SDCARD_PRINT_FILE FILENAME="long.nc"')
        await self.until(lambda: self.st('print_stats')['state']
                         == 'printing')
        # Drop the connection to the board (as a WiFi loss would)
        self.bridge.client.link.close()
        await self.until(lambda: self.st('webhooks')['state'] == 'shutdown')
        self.assertIsNotNone(self.emu.machine.job)
        await self.until(lambda: self.st('webhooks')['state'] == 'ready',
                         10.)
        self.assertIn(self.st('print_stats')['state'],
                      ('printing', 'complete'), self.st('print_stats'))
        await self.until(lambda: self.st('print_stats')['state']
                         == 'complete', 40.)

    async def test_board_reset_cancels_the_job(self):
        # A real reset (Ctrl-X) ends the program
        await self.home()
        await self.write_prog('long.nc', 'G0 X10 Y10\nM3\n'
                              + 'G1 X400 F6000\nG1 X10\n' * 3 + 'M5\n')
        await self.c.gcode('SDCARD_PRINT_FILE FILENAME="long.nc"')
        await self.until(lambda: self.st('print_stats')['state']
                         == 'printing')
        self.emu.machine.realtime(0x18)
        await self.until(lambda: self.st('print_stats')['state']
                         == 'cancelled', 10., msg='reset not noticed')

    async def test_emergency_stop(self):
        await self.home()
        await self.c.gcode('G0 X1000')
        await self.until(lambda: self.st('cnc_motion')['state'] == 'run')
        await self.c.call('emergency_stop')
        await self.until(lambda: self.st('cnc_safety')['state'] != 'ok')
        self.assertTrue(any('Emergency' in x for x in self.c.output))


class ProtocolTest(unittest.TestCase):
    def test_status_report(self):
        st = grbl.parse_status('<Hold:0|MPos:1.000,2.500,-3.000|FS:1200,0|'
                               'WCO:10,20,30|Ov:110,50,100|Pn:PZ|'
                               'SD:45.20,/sd/part.nc>')
        self.assertEqual(st['state'], 'Hold')
        self.assertEqual(st['substate'], '0')
        self.assertEqual(st['mpos'], [1., 2.5, -3.])
        self.assertEqual(st['ov'], [110, 50, 100])
        self.assertEqual(st['sd'], (45.2, '/sd/part.nc'))
        self.assertIsNone(grbl.parse_status('ok'))

    def test_replies_and_brackets(self):
        self.assertEqual(grbl.parse_reply('ok'), ('ok', None))
        self.assertEqual(grbl.parse_reply('error:20'), ('error', 20))
        self.assertEqual(grbl.parse_reply('ALARM:2'), ('alarm', 2))
        self.assertEqual(grbl.parse_probe('1.0,2.0,-60.0:1'),
                         ([1., 2., -60.], True))
        self.assertEqual(grbl.parse_gc('G0 G55 G17 G21 G90 G94 M3 M9 T0 F500 '
                                       'S0')['wcs'], 'G55')
        self.assertEqual(grbl.parse_version(
            "Grbl 3.9 [FluidNC v3.9.9 (wifi) '$' for help]"), 'v3.9.9')

    def test_override_bytes(self):
        b = grbl.feed_override_bytes(100, 137)
        self.assertEqual(b, grbl.RT_FEED_PLUS_10 * 3 + grbl.RT_FEED_PLUS_1 * 7)
        b = grbl.feed_override_bytes(150, 100)
        self.assertEqual(b, grbl.RT_FEED_100)
        self.assertEqual(grbl.rapid_override_byte(60)[1], 50)

    def test_program_check_arcs_and_stats(self):
        res = program.check(['G90', 'G0 X10 Y10', 'M3',
                             'G2 X30 Y10 I10 J0 F1000', 'M5'],
                            [0., 0., 0.], [(0., 100.), (0., 100.),
                                           (-50., 0.)])
        self.assertTrue(res['ok'], res['errors'])
        self.assertAlmostEqual(res['stats']['cut_mm'], 31.4, places=1)
        self.assertEqual(res['stats']['pierces'], 1)
        # The arc bulges below Y = 0
        res = program.check(['G0 X10 Y5', 'G3 X30 Y5 I10 J0 F1000'],
                            [0., 0., 0.], [(0., 100.), (0., 100.), None])
        self.assertFalse(res['ok'])

    def test_pierce_offsets(self):
        data = b'(M3 in a comment)\nG0 X1\nM3\nG1 X2\nM5\nM03 S1\nM30\n'
        self.assertEqual(B.pierce_offsets(data), [24, 36])

    def test_discover_parsers(self):
        info = D.parse_esp800(
            'FW version: FluidNC v4.1.1 # FW target:grbl-embedded  # FW '
            'HW:Direct SD  # primary sd:/sd # hostname:fluidnc # axis:3')
        self.assertEqual(info['version'], 'v4.1.1')
        self.assertEqual(info['hostname'], 'fluidnc')
        self.assertEqual(info['axis'], '3')
        self.assertIsNone(D.parse_esp800('<html>router</html>'))
        i = D.parse_info(['[VER:4.1 FluidNC v4.1.1 (esp32s3-wifi) :]',
                          '[OPT:MPHS]', '[MSG:Machine: CNC Plasma]'])
        self.assertEqual(i, {'version': 'v4.1.1', 'build': 'esp32s3-wifi',
                             'machine': 'CNC Plasma'})
        self.assertEqual(D.dechunk(b'5\r\nhello\r\n0\r\n\r\n'),
                         b'hello')
        self.assertTrue(D.valid_host('192.168.1.169'))
        self.assertTrue(D.valid_host('fluidnc.local'))
        self.assertFalse(D.valid_host('a b'))
        self.assertFalse(D.valid_host('$(x)'))

    def test_update_ini(self):
        t = '# c\n[fluidnc]\nhost: 1.2.3.4\n# keep\n\n[x]\na: 1\n'
        out = B.update_ini(t, 'fluidnc', {'host': '5.6.7.8',
                                          'machine_type': 'mill'})
        self.assertEqual(out, '# c\n[fluidnc]\nhost: 5.6.7.8\n# keep\n'
                         'machine_type: mill\n\n[x]\na: 1\n')

    def test_http_list_of_fluidnc_4_1(self):
        import client
        f = client.HttpFiles('127.0.0.1')
        f._get = lambda path, args: json.dumps({'status': 'No SD card'})
        with self.assertRaises(IOError):
            f.list_sync('sd')
        f._get = lambda path, args: json.dumps({'files': [
            {'name': 'a.nc', 'size': '4096'},
            {'name': '.Trashes', 'size': '-1'}], 'status': 'Ok'})
        self.assertEqual(f.list_sync('sd'), {'a.nc': 4096})


if __name__ == '__main__':
    unittest.main()
