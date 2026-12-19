# -*- coding: utf-8 -*-
# CNC mode spindle: relay, PWM, 0-10 V (via PWM) or VFD over Modbus RTU
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# [cnc_spindle]
# driver: relay | pwm | analog | modbus
# enable_pin: ...          # relay / pwm / analog: spindle on (contactor,
#                          # VFD "run" input); always off on MCU shutdown
# dir_pin: ...             # optional: high = counter-clockwise (M4)
# pwm_pin: ...             # pwm / analog: speed signal
# pwm_cycle_time: 0.001    # analog: into a PWM -> 0-10 V converter
# min_rpm: 0
# max_rpm: 24000
# min_power: 0.0           # pwm/analog output at min_rpm (0..1)
# max_power: 1.0           # pwm/analog output at max_rpm
# spin_up_time: 5.0        # s from standstill to max_rpm
# spin_down_time: 5.0      # s from max_rpm to standstill
# # modbus (RS485 adapter on the host):
# serial: /dev/ttyUSB0     # or "simulated" (built-in simulated VFD)
# baud: 9600
# modbus_address: 1
# control_register: ...    # write: run forward / reverse / stop values
# run_forward_value: ...
# run_reverse_value: ...
# stop_value: ...
# speed_register: ...      # write: speed (frequency) command
# speed_feedback_register: # optional read: output speed (at speed check)
# max_freq: 400            # Hz at max_rpm (speed registers are frequency)
# freq_multiplier: 100     # register units per Hz (0.01 Hz = 100)
# at_speed_tolerance: 0.05 # with feedback: within 5 % = at speed
#
# M3 S<rpm> clockwise, M4 S<rpm> counter-clockwise, M5 stop; an S word
# alone in a program (CNC_SPINDLE_SPEED S=<rpm>) changes the speed of a
# running spindle. Every change waits for the
# queued motion first and then for the spindle: with a VFD that reports
# its output speed until it is at speed, otherwise for the ramp time
# (spin_up_time / spin_down_time scaled by the speed change). Changing
# the direction stops the spindle first.
# CNC_SPINDLE_OVERRIDE S=<10..200> scales the speed (realtime command).
#
# A feed hold keeps the spindle running (the tool must not stop in the
# material); a cycle stop, an error of a program and a shutdown switch it
# off. This is no safety function: the hardware E-stop must cut the
# spindle power (VFD enable / contactor) without any software involved.
import logging
import threading
from .cnc_motion import CycleStop

OUTPUT_MIN_TIME = 0.100
WAIT_POLL_TIME = 0.050
FEEDBACK_POLL_TIME = 0.5
MODBUS_TIMEOUT = 0.3

def crc16(data):
    crc = 0xFFFF
    for b in bytearray(data):
        crc ^= b
        for _ in range(8):
            if crc & 1:
                crc = (crc >> 1) ^ 0xA001
            else:
                crc >>= 1
    return crc

def modbus_frame(address, function, reg, value):
    body = bytearray([address, function, (reg >> 8) & 0xFF, reg & 0xFF,
                      (value >> 8) & 0xFF, value & 0xFF])
    crc = crc16(body)
    return bytes(body + bytearray([crc & 0xFF, crc >> 8]))

class ModbusError(Exception):
    pass

class SimulatedVfd:
    # A VFD as seen over Modbus: registers, ramp to the commanded
    # frequency. Only for tests (serial: simulated).
    def __init__(self, reactor, ramp_hz_per_s):
        self.reactor = reactor
        self.regs = {}
        self.freq = 0.
        self.last = reactor.monotonic()
        self.ramp = ramp_hz_per_s
        self.running = 0      # 0 stop, 1 forward, -1 reverse
        self.control = None
    def setup(self, control, values, speed_reg, feedback_reg, mult):
        self.control = control
        self.values = values  # (forward, reverse, stop)
        self.speed_reg = speed_reg
        self.feedback_reg = feedback_reg
        self.mult = mult
    def _update(self):
        now = self.reactor.monotonic()
        dt = now - self.last
        self.last = now
        target = 0.
        if self.running:
            target = self.regs.get(self.speed_reg, 0) / float(self.mult)
        step = self.ramp * dt
        if abs(target - self.freq) <= step:
            self.freq = target
        else:
            self.freq += step if target > self.freq else -step
    def transfer(self, frame):
        self._update()
        addr, func = bytearray(frame[:2])
        reg = (bytearray(frame)[2] << 8) | bytearray(frame)[3]
        value = (bytearray(frame)[4] << 8) | bytearray(frame)[5]
        if func == 6:
            self.regs[reg] = value
            if reg == self.control:
                fwd, rev, stop = self.values
                self.running = {fwd: 1, rev: -1, stop: 0}.get(value,
                                                             self.running)
            return frame
        if func == 3:
            v = int(round(self.freq * self.mult)) \
                if reg == self.feedback_reg else self.regs.get(reg, 0)
            body = bytearray([addr, 3, 2, (v >> 8) & 0xFF, v & 0xFF])
            crc = crc16(body)
            return bytes(body + bytearray([crc & 0xFF, crc >> 8]))
        raise ModbusError("simulated VFD: function %d" % (func,))

class ModbusLink:
    # Modbus RTU master in a worker thread (blocking serial I/O must not
    # stall the reactor). Requests are serialized; results come back to
    # the reactor with register_async_callback.
    def __init__(self, printer, port, baud, address, simulated):
        self.printer = printer
        self.reactor = printer.get_reactor()
        self.port = port
        self.baud = baud
        self.address = address
        self.simulated = simulated
        self.ser = None
        self.lock = threading.Lock()
        self.errors = 0
    def _open(self):
        if self.ser is None:
            import serial
            self.ser = serial.Serial(self.port, self.baud, timeout=
                                     MODBUS_TIMEOUT)
    def _transfer_blocking(self, frame, reply_len):
        with self.lock:
            if self.simulated is not None:
                return self.simulated.transfer(frame)
            self._open()
            self.ser.reset_input_buffer()
            self.ser.write(frame)
            reply = self.ser.read(reply_len)
            if len(reply) != reply_len:
                raise ModbusError("no reply from the VFD (%d bytes)"
                                  % (len(reply),))
            return reply
    def request(self, function, reg, value):
        # Blocks the calling greenlet (reactor keeps running)
        frame = modbus_frame(self.address, function, reg, value)
        reply_len = 8 if function == 6 else 7
        if self.simulated is not None:
            reply = self.simulated.transfer(frame)
        else:
            done = {}
            completion = self.reactor.completion()
            def worker():
                try:
                    done['reply'] = self._transfer_blocking(frame,
                                                            reply_len)
                except Exception as e:
                    done['error'] = e
                self.reactor.async_complete(completion, True)
            threading.Thread(target=worker, daemon=True).start()
            completion.wait(self.reactor.monotonic() + MODBUS_TIMEOUT * 4)
            if 'error' in done:
                self.errors += 1
                raise ModbusError(str(done['error']))
            if 'reply' not in done:
                self.errors += 1
                raise ModbusError("VFD request timed out")
            reply = done['reply']
        reply = bytearray(reply)
        if len(reply) < 5 or crc16(reply[:-2]) != (reply[-2]
                                                   | (reply[-1] << 8)):
            self.errors += 1
            raise ModbusError("bad CRC in the VFD reply")
        if reply[1] & 0x80:
            self.errors += 1
            raise ModbusError("VFD exception code %d" % (reply[2],))
        if function == 3:
            return (reply[3] << 8) | reply[4]
        return value

class CncSpindle:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        machine = self.printer.load_object(config, 'machine')
        if machine.motion is None:
            raise config.error("[cnc_spindle] requires a CNC machine type in"
                               " [machine]")
        self.motion = machine.motion
        self.driver = config.getchoice('driver', {d: d for d in [
            'relay', 'pwm', 'analog', 'modbus']})
        self.min_rpm = config.getfloat('min_rpm', 0., minval=0.)
        self.max_rpm = config.getfloat('max_rpm', above=self.min_rpm)
        self.spin_up_time = config.getfloat('spin_up_time', 5., minval=0.,
                                            maxval=120.)
        self.spin_down_time = config.getfloat('spin_down_time', 5.,
                                              minval=0., maxval=120.)
        self.batch = bool(self.printer.get_start_args().get('debugoutput'))
        ppins = self.printer.lookup_object('pins')
        self.enable_pin = self.dir_pin = self.pwm_pin = None
        self.modbus = None
        self.mcu = None
        if self.driver in ('relay', 'pwm', 'analog'):
            self.enable_pin = self._digital(ppins, config.get('enable_pin'))
            dp = config.get('dir_pin', None)
            if dp is not None:
                self.dir_pin = self._digital(ppins, dp)
        if self.driver in ('pwm', 'analog'):
            self.pwm_pin = ppins.setup_pin('pwm', config.get('pwm_pin'))
            self.pwm_pin.setup_cycle_time(config.getfloat(
                'pwm_cycle_time', 0.001, above=0., maxval=0.1))
            self.pwm_pin.setup_max_duration(0.)
            self.pwm_pin.setup_start_value(0., 0.)
            self.min_power = config.getfloat('min_power', 0., minval=0.,
                                             maxval=1.)
            self.max_power = config.getfloat('max_power', 1.,
                                             above=self.min_power, maxval=1.)
            self.mcu = self.pwm_pin.get_mcu()
        if self.enable_pin is not None and self.mcu is None:
            self.mcu = self.enable_pin.get_mcu()
        self.feedback = False
        if self.driver == 'modbus':
            self._setup_modbus(config)
        self.at_speed_tolerance = config.getfloat(
            'at_speed_tolerance', 0.05, above=0., maxval=0.5)
        # State
        self.direction = 0        # 0 off, 1 clockwise (M3), -1 (M4)
        self.rpm_programmed = 0.  # last S word
        self.rpm_command = 0.     # what the spindle is told (override)
        self.rpm_actual = 0.      # feedback or estimate
        self.override = 1.
        self.phase = 'off'        # off, spin_up, at_speed, spin_down
        self.last_out_time = 0.
        self.last_error = ''
        self.aborted = False
        self.ramp_start = None    # (time, from rpm, to rpm, duration)
        self.waiting = False      # a command waits for the spindle
        self.poll_timer = None
        self.printer.register_event_handler("cnc:cycle_stop",
                                            self._handle_cycle_stop)
        self.printer.register_event_handler("klippy:shutdown",
                                            self._handle_shutdown)
        self.printer.register_event_handler("klippy:ready",
                                            self._handle_ready)
        gcode = self.printer.lookup_object('gcode')
        for cmd in ('M3', 'M4', 'M5'):
            if gcode.register_command(cmd, None) is not None:
                raise config.error("[cnc_spindle]: %s is already used (only"
                                   " one spindle or torch per machine)"
                                   % (cmd,))
        gcode.register_command('M3', self.cmd_M3, desc=self.cmd_M3_help)
        gcode.register_command('M4', self.cmd_M4, desc=self.cmd_M4_help)
        gcode.register_command('M5', self.cmd_M5, desc=self.cmd_M5_help)
        gcode.register_command('CNC_SPINDLE_SPEED', self.cmd_SPEED,
                               desc=self.cmd_SPEED_help)
        gcode.register_command('CNC_SPINDLE_OVERRIDE',
                               self.cmd_CNC_SPINDLE_OVERRIDE,
                               desc=self.cmd_CNC_SPINDLE_OVERRIDE_help)
        self.motion.register_realtime_params('CNC_SPINDLE_OVERRIDE',
                                             self.cmd_CNC_SPINDLE_OVERRIDE)
    def _digital(self, ppins, desc):
        pin = ppins.setup_pin('digital_out', desc)
        pin.setup_max_duration(0.)
        pin.setup_start_value(0, 0)
        return pin
    def _setup_modbus(self, config):
        port = config.get('serial')
        baud = config.getint('baud', 9600, minval=1200)
        address = config.getint('modbus_address', 1, minval=1, maxval=247)
        def reg(name, *default):
            # Registers are usually written in hex (0x2000), which
            # config.getint cannot parse.
            raw = config.get(name, *default)
            if raw is None:
                return None
            try:
                val = int(str(raw).strip(), 0)
            except ValueError:
                raise config.error("Unable to parse option '%s' in section"
                                   " '%s': %r is not a number"
                                   % (name, config.get_name(), raw))
            if not 0 <= val <= 0xFFFF:
                raise config.error("Option '%s' in section '%s' must be"
                                   " between 0 and 0xFFFF"
                                   % (name, config.get_name()))
            return val
        self.reg_control = reg('control_register')
        self.val_fwd = reg('run_forward_value')
        self.val_rev = reg('run_reverse_value')
        self.val_stop = reg('stop_value')
        self.reg_speed = reg('speed_register')
        self.reg_feedback = reg('speed_feedback_register', None)
        self.feedback = self.reg_feedback is not None
        self.max_freq = config.getfloat('max_freq', 400., above=0.)
        self.freq_mult = config.getfloat('freq_multiplier', 100., above=0.)
        simulated = None
        if port == 'simulated':
            ramp = self.max_freq / max(self.spin_up_time, 0.1)
            simulated = SimulatedVfd(self.reactor, ramp)
            simulated.setup(self.reg_control, (self.val_fwd, self.val_rev,
                                               self.val_stop),
                            self.reg_speed, self.reg_feedback,
                            self.freq_mult)
        elif not self.batch:
            try:
                import serial # noqa: F401
            except ImportError:
                raise config.error("[cnc_spindle] modbus needs pyserial")
        self.modbus = ModbusLink(self.printer, port, baud, address,
                                 simulated)
    def _handle_ready(self):
        if self.modbus is not None and not self.batch:
            # Known state at start: stopped
            try:
                self.modbus.request(6, self.reg_control, self.val_stop)
            except ModbusError as e:
                self.last_error = "VFD: %s" % (e,)
                logging.warning("cnc_spindle: %s", self.last_error)
            if self.feedback:
                self.poll_timer = self.reactor.register_timer(
                    self._poll_feedback, self.reactor.NOW)
    def _poll_feedback(self, eventtime):
        # Output speed of the VFD for the interface while no command
        # waits for it (override changes, coasting down after a stop)
        if self.printer.is_shutdown():
            return self.reactor.NEVER
        if not self.waiting and (self.direction or self.rpm_actual > 0.):
            try:
                self.rpm_actual = self._read_feedback()
                self._update_phase()
            except ModbusError as e:
                self.last_error = "VFD: %s" % (e,)
        return self.reactor.monotonic() + FEEDBACK_POLL_TIME
    def _update_phase(self):
        if self.waiting:
            return
        target = self.rpm_command if self.direction else 0.
        tol = max(self.at_speed_tolerance * max(target, 1.), 1.)
        if abs(self.rpm_actual - target) <= tol:
            self.phase = 'at_speed' if self.direction else 'off'
        else:
            self.phase = 'spin_up' if self.rpm_actual < target else (
                'spin_down')
    # Outputs
    def _out_time(self):
        est = self.mcu.estimated_print_time(self.reactor.monotonic())
        t = max(est + OUTPUT_MIN_TIME, self.last_out_time + OUTPUT_MIN_TIME)
        self.last_out_time = t
        return t
    def _power(self, rpm):
        if rpm <= 0.:
            return 0.
        span = self.max_rpm - self.min_rpm
        r = (rpm - self.min_rpm) / span if span > 0. else 1.
        return self.min_power + (self.max_power - self.min_power) * r
    def _apply(self, direction, rpm):
        # Send the new state to the hardware (no waiting here)
        if self.driver == 'modbus':
            if self.batch:
                return
            freq = rpm / self.max_rpm * self.max_freq
            value = int(round(freq * self.freq_mult))
            if direction:
                self.modbus.request(6, self.reg_speed, min(value, 0xFFFF))
                self.modbus.request(6, self.reg_control, self.val_fwd
                                    if direction > 0 else self.val_rev)
            else:
                self.modbus.request(6, self.reg_control, self.val_stop)
            return
        t = self._out_time()
        if self.dir_pin is not None:
            self.dir_pin.set_digital(t, 1 if direction < 0 else 0)
        if self.pwm_pin is not None:
            self.pwm_pin.set_pwm(t, self._power(rpm) if direction else 0.)
        self.enable_pin.set_digital(t, 1 if direction else 0)
    def _clamp(self, rpm):
        rpm *= self.override
        if rpm <= 0.:
            return 0.
        return min(self.max_rpm, max(self.min_rpm, rpm))
    # Speed estimate without feedback (linear ramp)
    def _estimate(self, eventtime):
        if self.ramp_start is None:
            return self.rpm_actual
        t0, a, b, dur = self.ramp_start
        if dur <= 0. or eventtime >= t0 + dur:
            return b
        return a + (b - a) * (eventtime - t0) / dur
    def _ramp_time(self, a, b):
        full = self.spin_up_time if b > a else self.spin_down_time
        return full * abs(b - a) / self.max_rpm
    def _read_feedback(self):
        v = self.modbus.request(3, self.reg_feedback, 0)
        return v / self.freq_mult / self.max_freq * self.max_rpm
    def _wait(self, target, wait):
        # Wait until the spindle reaches target rpm (or its ramp time)
        eventtime = self.reactor.monotonic()
        start = self.rpm_actual
        dur = self._ramp_time(start, target)
        self.ramp_start = (eventtime, start, target, dur)
        if not wait or self.batch:
            self.rpm_actual = target
            self.ramp_start = None
            return
        self.phase = 'spin_up' if target >= start and target else (
            'spin_down')
        timeout = eventtime + dur * 2. + 5.
        end = eventtime + dur
        self.waiting = True
        try:
            self._wait_loop(target, eventtime, end, timeout)
        finally:
            self.waiting = False
        self.ramp_start = None
        if not self.feedback:
            self.rpm_actual = target
    def _wait_loop(self, target, eventtime, end, timeout):
        while True:
            if self.aborted or self.printer.is_shutdown():
                self.ramp_start = None
                raise CycleStop()
            if self.feedback:
                try:
                    self.rpm_actual = self._read_feedback()
                except ModbusError as e:
                    self.last_error = "VFD: %s" % (e,)
                    raise self.printer.command_error(self.last_error)
                tol = max(self.at_speed_tolerance * max(target, 1.), 1.)
                if abs(self.rpm_actual - target) <= tol:
                    break
                if eventtime > timeout:
                    self.last_error = ("Spindle not at speed: %.0f of %.0f"
                                       " rpm" % (self.rpm_actual, target))
                    raise self.printer.command_error(self.last_error)
            else:
                self.rpm_actual = self._estimate(eventtime)
                if eventtime >= end:
                    break
            eventtime = self.reactor.pause(eventtime + WAIT_POLL_TIME)
    def _set(self, direction, rpm_programmed, wait=True):
        toolhead = self.printer.lookup_object('toolhead')
        toolhead.wait_moves()
        self.aborted = False
        target = self._clamp(rpm_programmed) if direction else 0.
        if direction and target <= 0.:
            raise self.printer.command_error(
                "Spindle: no speed (S) programmed")
        try:
            if direction and self.direction and direction != self.direction:
                # Reversing: stop first
                self._apply(0, 0.)
                self.direction = 0
                self._wait(0., wait)
            self.rpm_programmed = rpm_programmed
            self.rpm_command = target
            self.direction = direction
            self._apply(direction, target)
            self._wait(target, wait)
            self.phase = 'at_speed' if direction else 'off'
            if not direction:
                self.rpm_programmed = rpm_programmed
        except CycleStop:
            self._off_now()
        except ModbusError as e:
            self.last_error = "VFD: %s" % (e,)
            self._off_now()
            raise self.printer.command_error(self.last_error)
        except self.printer.command_error:
            self._off_now()
            raise
    def _off_now(self):
        self.direction = 0
        self.rpm_command = 0.
        self.phase = 'spin_down' if self.rpm_actual > 0. else 'off'
        self.ramp_start = (self.reactor.monotonic(), self.rpm_actual, 0.,
                           self._ramp_time(self.rpm_actual, 0.))
        try:
            if self.driver != 'modbus' or not self.batch:
                self._apply(0, 0.)
        except ModbusError as e:
            self.last_error = "VFD: %s" % (e,)
            logging.warning("cnc_spindle: stop failed: %s", e)
    # Interface for other modules (tool change)
    def stop_and_wait(self):
        if self.direction or self.rpm_actual > 0.:
            self._set(0, self.rpm_programmed)
    def is_running(self):
        return bool(self.direction)
    # Events
    def _handle_cycle_stop(self):
        self.aborted = True
        if self.direction:
            self._off_now()
    def _handle_shutdown(self):
        # MCU outputs go off by themselves (shutdown value 0); a VFD on
        # Modbus is told to stop as a courtesy - the E-stop must cut it
        self.aborted = True
        self.direction = 0
        self.rpm_command = 0.
        self.phase = 'off'
        if self.modbus is not None and not self.batch:
            def stop(eventtime):
                try:
                    self.modbus.request(6, self.reg_control, self.val_stop)
                except Exception:
                    logging.exception("cnc_spindle: VFD stop at shutdown")
            self.reactor.register_callback(stop)
    # Commands
    def _speed_arg(self, gcmd):
        s = gcmd.get_float('S', None, minval=0.)
        if s is None:
            return self.rpm_programmed
        if s > self.max_rpm:
            gcmd.respond_info("S%.0f above max_rpm, limited to %.0f"
                              % (s, self.max_rpm))
        elif 0. < s < self.min_rpm:
            gcmd.respond_info("S%.0f below min_rpm, raised to %.0f"
                              % (s, self.min_rpm))
        return s
    cmd_M3_help = "Spindle on clockwise (S = rpm)"
    def cmd_M3(self, gcmd):
        self._set(1, self._speed_arg(gcmd))
    cmd_M4_help = "Spindle on counter-clockwise (S = rpm)"
    def cmd_M4(self, gcmd):
        if self.driver != 'modbus' and self.dir_pin is None:
            raise gcmd.error("M4: the spindle has no direction output"
                             " (dir_pin)")
        self._set(-1, self._speed_arg(gcmd))
    cmd_M5_help = "Spindle stop"
    def cmd_M5(self, gcmd):
        self._set(0, self.rpm_programmed)
    cmd_SPEED_help = "Spindle speed (S word without M3/M4 in a program)"
    def cmd_SPEED(self, gcmd):
        # "S12000" alone in a program: new speed, applied when running
        s = self._speed_arg(gcmd)
        if self.direction:
            self._set(self.direction, s)
        else:
            self.rpm_programmed = s
    cmd_CNC_SPINDLE_OVERRIDE_help = "Spindle speed override (S=10..200 %)"
    def cmd_CNC_SPINDLE_OVERRIDE(self, gcmd):
        value = gcmd.get_float('S', minval=10., maxval=200.)
        self.override = value / 100.
        if self.direction:
            target = self._clamp(self.rpm_programmed)
            # No waiting (realtime command): the speed changes on its own
            self.ramp_start = (self.reactor.monotonic(), self.rpm_actual,
                               target, self._ramp_time(self.rpm_actual,
                                                       target))
            self.rpm_command = target
            try:
                self._apply(self.direction, target)
            except ModbusError as e:
                self.last_error = "VFD: %s" % (e,)
                raise gcmd.error(self.last_error)
        gcmd.respond_info("Spindle override %d%%" % (round(value),))
    def get_status(self, eventtime=None):
        if eventtime is None:
            eventtime = self.reactor.monotonic()
        actual = self.rpm_actual
        if (self.ramp_start is not None and not self.feedback
                and not self.waiting):
            actual = self._estimate(eventtime)
            if eventtime >= self.ramp_start[0] + self.ramp_start[3]:
                self.rpm_actual = actual
                self.ramp_start = None
                self._update_phase()
            else:
                t0, a, b, dur = self.ramp_start
                self.phase = 'spin_up' if b > a else 'spin_down'
        return {
            'driver': self.driver,
            'direction': {1: 'cw', -1: 'ccw'}.get(self.direction, 'off'),
            'phase': self.phase,
            'rpm_programmed': round(self.rpm_programmed, 1),
            'rpm_command': round(self.rpm_command, 1),
            'rpm_actual': round(actual, 1),
            'override': round(self.override * 100., 1),
            'min_rpm': self.min_rpm,
            'max_rpm': self.max_rpm,
            'feedback': self.feedback,
            'has_dir': self.driver == 'modbus' or self.dir_pin is not None,
            'last_error': self.last_error,
        }

def load_config(config):
    return CncSpindle(config)
