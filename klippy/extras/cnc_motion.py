# -*- coding: utf-8 -*-
# CNC mode motion executor: feed hold and resume
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Sits between gcode_move and the toolhead as a G-code move transform.
# Every move is cut into short segments (a fraction of the commit horizon)
# and fed to the toolhead one by one. A feed hold simply stops feeding:
# the toolhead lookahead then plans a smooth stop at the end of what was
# already fed, which is at most about one commit horizon away. Resume
# continues feeding the remaining segments from standstill.
#
# Hold and resume must work while a G-code line is still executing (the
# G-code mutex is then held by that line). They are therefore accepted as
# "realtime" requests: webhook endpoints cnc/hold and cnc/resume, and the
# plain console commands PAUSE / RESUME / CNC_HOLD / CNC_RESUME sent
# through the API are intercepted before they wait for the mutex.
import logging, math
import chelper, toolhead as toolhead_mod
from .cnc_stop import CycleStop

STATE_POLL_TIME = 0.020
FED_HISTORY_TIME = 5.     # keep fed segments this long after their end
MAX_FUTURE = 4096         # max trapq entries inspected by a hold replan
MIN_CUT_LEAD = 0.050      # never change motion closer than this to "now"
CUT_MARGIN = 0.002
STOP_TIMEOUT = 10.        # max wait for the program to unwind on stop

class CncMotion:
    def __init__(self, config, cnc_toolhead):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        self.cnc_toolhead = cnc_toolhead
        self.segment_ratio = config.getfloat('segment_ratio', 0.25,
                                             minval=0.05, maxval=1.)
        self.min_segment_length = config.getfloat('min_segment_length', 1.,
                                                  minval=0.1)
        self.toolhead = self.next_transform = None
        # Hold state; reported state is idle / run / hold (stopping) / held
        self.hold_requested = False
        # Running probe move (AbortableEndstop of cnc_probe)
        self.probing = None
        self.stop_requested = False
        self.stop_kind = ''
        self.stop_count = 0
        self.jog_active = False
        self.standstill = False
        self.hold_time = self.held_time = 0.
        self.hold_count = 0
        self.last_hold_latency = 0.
        self.active_moves = 0
        self.fed = []
        self.refeed = []
        self.path_ds = 0.      # length along the surface of the next move
        self.replan_count = 0
        self.last_replan = {}
        self.realtime_handlers = {}
        self.realtime_param_handlers = {}
        # Overrides (feed override lives in gcode_move.speed_factor = M220)
        self.rapid_override = 1.
        self.rapid_pending = False
        self.min_feed_override = config.getfloat(
            'min_feed_override', 10., minval=1., maxval=100.)
        self.max_feed_override = config.getfloat(
            'max_feed_override', 200., minval=100., maxval=1000.)
        self.gcode_move = None
        self.state_timer = None
        # Register realtime handlers
        self.register_realtime('CNC_HOLD', self.request_hold)
        self.register_realtime('PAUSE', self.request_hold)
        self.register_realtime('CNC_RESUME', self.request_resume)
        self.register_realtime('RESUME', self.request_resume)
        self.register_realtime('CNC_STOP', self.request_stop)
        self.register_realtime('CANCEL_PRINT', self.request_stop)
        self.register_realtime_params('M220', self.cmd_M220)
        self.register_realtime_params('CNC_RAPID_OVERRIDE',
                                      self.cmd_CNC_RAPID_OVERRIDE)
        gcode = self.printer.lookup_object('gcode')
        gcode.register_command('CNC_HOLD', self.cmd_CNC_HOLD,
                               desc=self.cmd_CNC_HOLD_help)
        gcode.register_command('CNC_RESUME', self.cmd_CNC_RESUME,
                               desc=self.cmd_CNC_RESUME_help)
        gcode.register_command('CNC_STOP', self.cmd_CNC_STOP,
                               desc=self.cmd_CNC_STOP_help)
        gcode.register_command('CNC_RAPID_OVERRIDE',
                               self.cmd_CNC_RAPID_OVERRIDE,
                               desc=self.cmd_CNC_RAPID_OVERRIDE_help)
        self.pre_move_hooks = []
        webhooks = self.printer.lookup_object('webhooks')
        webhooks.register_endpoint('cnc/hold', self._handle_web_hold)
        webhooks.register_endpoint('cnc/resume', self._handle_web_resume)
        webhooks.register_endpoint('cnc/stop', self._handle_web_stop)
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
        self.printer.register_event_handler("klippy:ready",
                                            self._handle_ready)
        self.printer.register_event_handler("klippy:shutdown",
                                            self._handle_shutdown)
    # Setup
    def _handle_connect(self):
        self.toolhead = self.printer.lookup_object('toolhead')
        gcode_move = self.printer.lookup_object('gcode_move')
        # force: a transform below (sheet map, bed mesh) stays chained
        self.next_transform = gcode_move.set_move_transform(self,
                                                            force=True)
        self.gcode_move = gcode_move
        # G0 is a rapid move (max velocity) in CNC mode, M220 is clamped
        gcode = self.printer.lookup_object('gcode')
        gcode.register_command('G0', None)
        gcode.register_command('G0', self.cmd_G0)
        self.orig_M220 = gcode.register_command('M220', None)
        gcode.register_command('M220', self.cmd_M220)
        self._install_realtime_intercept()
        # the names of the print mode (Studio, Moonraker) must never be
        # "Unknown command" in the CNC mode: they do what the CNC_ ones do
        # (a [pause_resume] section of the config keeps its own)
        for name, func in (('PAUSE', self.cmd_CNC_HOLD),
                           ('RESUME', self.cmd_CNC_RESUME),
                           ('CANCEL_PRINT', self.cmd_CNC_STOP)):
            if name not in gcode.ready_gcode_handlers:
                gcode.register_command(name, func, desc="Same as "
                                       + func.__name__[4:])
    def _handle_ready(self):
        self.state_timer = self.reactor.register_timer(self._update_state)
    def _handle_shutdown(self):
        self.hold_requested = self.stop_requested = False
        self.refeed = []
    def _install_realtime_intercept(self):
        # Wrap the webhooks "gcode/script" endpoint so that realtime
        # commands are executed at once instead of queueing for the mutex.
        webhooks = self.printer.lookup_object('webhooks')
        endpoints = getattr(webhooks, '_endpoints', None)
        if endpoints is None or 'gcode/script' not in endpoints:
            logging.warning("cnc_motion: realtime intercept not installed")
            return
        orig = endpoints['gcode/script']
        gcode = self.printer.lookup_object('gcode')
        def handle_script(web_request):
            script = web_request.get_str('script')
            line = script.strip()
            handler = self.realtime_handlers.get(line.upper())
            if handler is not None:
                msg = handler()
                if msg:
                    gcode.respond_info(msg)
                web_request.send({})
                return
            parts = line.split()
            if (parts and '\n' not in line
                    and parts[0].upper() in self.realtime_param_handlers):
                cmd = parts[0].upper()
                params = {}
                for p in parts[1:]:
                    if '=' in p:
                        k, v = p.split('=', 1)
                    else:
                        k, v = p[:1], p[1:]
                    params[k.upper()] = v
                gcmd = gcode.create_gcode_command(cmd, line, params)
                try:
                    self.realtime_param_handlers[cmd](gcmd)
                except gcode.error as e:
                    gcode.respond_raw("!! %s" % (str(e),))
                web_request.send({})
                return
            orig(web_request)
        endpoints['gcode/script'] = handle_script
    def register_realtime(self, cmd, handler):
        self.realtime_handlers[cmd.upper()] = handler
    def register_realtime_params(self, cmd, handler):
        # handler(gcmd) for realtime commands with parameters (M220 S50)
        self.realtime_param_handlers[cmd.upper()] = handler
    # Move transform interface
    def get_position(self):
        return self.next_transform.get_position()
    def move(self, newpos, speed):
        if self.stop_requested:
            # Rest of the program line after a cycle stop is discarded
            return
        # G-code waits while a jog owns the machine
        eventtime = self.reactor.monotonic()
        while self.jog_active and not self.printer.is_shutdown():
            eventtime = self.reactor.pause(eventtime + STATE_POLL_TIME)
        ds, self.path_ds = self.path_ds, 0.
        self._execute(newpos, speed, self.rapid_pending,
                      self.gcode_move.speed_factor, ds)
    def run_jog(self, newpos, speed):
        # Jog move (not scaled by overrides); returns once fully fed
        self.jog_active = True
        try:
            self._execute(newpos, speed, False, None)
        finally:
            self.jog_active = False
            self.gcode_move.reset_last_position()
    def wait_moves(self):
        # Waits for the end of the programmed motion. toolhead.wait_moves()
        # alone also returns at the standstill of a feed hold, with the rest
        # of the path still to come: a torch would then ignite (or go off)
        # in the wrong place. Raises CycleStop.
        self.active_moves += 1
        try:
            self.toolhead.wait_moves()
            while self.refeed:
                self._wait_and_refeed()
                self.toolhead.wait_moves()
            if self.stop_requested:
                raise CycleStop()
        finally:
            self.active_moves -= 1
    def lift_to(self, z):
        # Rapid up to a machine Z (never down), returns at the end of the
        # move. Feed hold and cycle stop apply.
        self.toolhead.wait_moves()
        pos = list(self.get_position())
        kin_st = self.toolhead.get_kinematics().get_status(None)
        z = min(z, kin_st['axis_maximum'][2])
        self.active_moves += 1
        try:
            if z > pos[2] + 1e-6 and not self.stop_requested:
                pos[2] = z
                self._execute(pos, 0., True, None)
            self.toolhead.wait_moves()
            while self.refeed:
                # Held on the way: the rest of the lift after the resume
                self._wait_and_refeed()
                self.toolhead.wait_moves()
        except CycleStop:
            pass
        finally:
            self.active_moves -= 1
            self.gcode_move.reset_last_position()
    def check_move(self, startpos, newpos, speed):
        # Validate a whole move against the machine limits before any of
        # its segments is queued (segments would otherwise run up to the
        # limit and fail there)
        move = toolhead_mod.Move(self.toolhead, startpos, newpos, speed)
        if move.move_d and move.is_kinematic_move:
            self.toolhead.get_kinematics().check_move(move)
    def _execute(self, newpos, speed, rapid, base_factor, ds=0.):
        self.active_moves += 1
        try:
            # Finish any path interrupted by a feed hold first
            self._wait_and_refeed()
            startpos = self.next_transform.get_position()
            eff_speed = self._effective_speed(speed, rapid, base_factor)
            self.check_move(startpos, newpos, eff_speed)
            axes_d = [newpos[i] - startpos[i] for i in range(3)]
            dist = math.sqrt(sum([d*d for d in axes_d]))
            if not dist and list(newpos[3:]) == list(startpos[3:]):
                # Nothing moves (e.g. "G1 F1000")
                return
            seg_len = max(self.min_segment_length,
                          eff_speed * self.cnc_toolhead.commit_horizon
                          * self.segment_ratio)
            count = max(1, int(math.ceil(dist / seg_len)))
            for i in range(1, count + 1):
                if i == count:
                    pos = list(newpos)
                else:
                    r = float(i) / count
                    pos = [startpos[j] + (newpos[j] - startpos[j]) * r
                           for j in range(len(newpos))]
                self._wait_and_refeed()
                self._feed_one(pos, speed, rapid, base_factor, ds / count)
        except CycleStop:
            pass
        finally:
            self.active_moves -= 1
    def register_pre_move_hook(self, hook):
        # hook() runs in the G-code context before every segment (after a
        # feed hold was released); a tool uses it to relight before the
        # motion continues. It may block, raise an error or CycleStop.
        self.pre_move_hooks.append(hook)
    def wait_while_held(self):
        self._wait_while_held()
    def _wait_and_refeed(self):
        while True:
            self._wait_while_held()
            for hook in self.pre_move_hooks:
                hook()
            if self.hold_requested:
                continue
            if not self.refeed:
                return
            pos, speed, rapid, base_factor, ds = self.refeed.pop(0)
            self._feed_one(pos, speed, rapid, base_factor, ds)
    def _effective_speed(self, speed, rapid, base_factor):
        if rapid:
            return self.toolhead.get_max_velocity()[0] * self.rapid_override
        if base_factor is None:
            # Jog: fixed speed, overrides do not apply
            return speed
        return speed * self.gcode_move.speed_factor / base_factor
    def _feed_one(self, pos, speed, rapid=False, base_factor=None, ds=0.):
        entry = {'end': list(pos), 'speed': speed, 'rapid': rapid,
                 'base_factor': base_factor, 'end_time': None, 'ds': ds}
        self.fed.append(entry)
        replans = self.replan_count
        # a path move (profile cutting) carries its length along the surface
        self.toolhead.path_d_next = ds or None
        try:
            self.next_transform.move(
                pos, self._effective_speed(speed, rapid, base_factor))
        finally:
            self.toolhead.path_d_next = None
        if self.replan_count == replans:
            def note_end(print_time, entry=entry):
                entry['end_time'] = print_time
            self.toolhead.register_lookahead_callback(note_end)
        # Forget segments that finished long ago
        expire = self.toolhead.print_time - FED_HISTORY_TIME
        while (len(self.fed) > 1 and self.fed[0]['end_time'] is not None
               and self.fed[0]['end_time'] < expire):
            self.fed.pop(0)
    def _wait_while_held(self):
        if not self.hold_requested:
            return
        eventtime = self.reactor.monotonic()
        while self.hold_requested:
            if self.stop_requested:
                raise CycleStop()
            if self.printer.is_shutdown():
                raise self.printer.command_error("Shutdown during feed hold")
            eventtime = self.reactor.pause(eventtime + STATE_POLL_TIME)
    # Feed hold replanning (decelerate inside the not yet stepped motion)
    def _accel_limit(self, axes_r):
        accel = self.toolhead.max_accel
        max_z_accel = getattr(self.toolhead.get_kinematics(), 'max_z_accel',
                              None)
        if max_z_accel and abs(axes_r[2]) > 1e-9:
            accel = min(accel, max_z_accel / abs(axes_r[2]))
        return accel
    def _replan_hold(self, eventtime):
        th = self.toolhead
        mq = self.cnc_toolhead.motion_queuing
        if self._path_mode():
            # Axis A rides on the toolhead queue: the committed moves (one
            # commit horizon) end normally, nothing new is fed
            return False
        if self.probing is not None:
            # A probe move is not in the planned queue: end it right here
            self.probing.abort()
            return False
        if not self.active_moves and not self.refeed:
            return False
        # Commit everything still in the lookahead (plans a stop at its end)
        th.get_last_move_time()
        est = self.cnc_toolhead.mcu.estimated_print_time(eventtime)
        cut_time = max(mq.last_step_gen_time + mq.get_kin_flush_delay(),
                       est + MIN_CUT_LEAD) + CUT_MARGIN
        ffi_main, ffi_lib = chelper.get_ffi()
        data = ffi_main.new('struct pull_move[%d]' % (MAX_FUTURE,))
        count = ffi_lib.trapq_cnc_extract_future(th.get_trapq(), data,
                                                 MAX_FUTURE, cut_time)
        if not count or count >= MAX_FUTURE:
            # Nothing left to change (or too much to inspect safely)
            return False
        moves = [data[i] for i in range(count)]
        # State at the cut time
        first = moves[0]
        dt = max(0., cut_time - first.print_time)
        v = first.start_v + first.accel * dt
        d0 = (first.start_v + .5 * first.accel * dt) * dt
        r = (first.x_r, first.y_r, first.z_r)
        pos = [first.start_x + r[0] * d0, first.start_y + r[1] * d0,
               first.start_z + r[2] * d0]
        cut_pos = list(pos)
        # Build the deceleration along the remaining path
        plan = []
        t = cut_time
        travel = 0.
        for idx, m in enumerate(moves):
            total = (m.start_v + .5 * m.accel * m.move_t) * m.move_t
            length = total - d0 if idx == 0 else total
            r = (m.x_r, m.y_r, m.z_r)
            if v <= 0.:
                break
            if length <= 1e-9 or (not m.start_v and not m.accel):
                continue
            accel = self._accel_limit(r)
            stop_d = v * v / (2. * accel)
            if stop_d <= length:
                move_t = v / accel
                plan.append((t, move_t, list(pos), r, v, accel))
                pos = [pos[i] + r[i] * stop_d for i in range(3)]
                t += move_t
                travel += stop_d
                v = 0.
                break
            v2 = math.sqrt(max(0., v * v - 2. * accel * length))
            move_t = (v - v2) / accel
            plan.append((t, move_t, list(pos), r, v, accel))
            pos = [pos[i] + r[i] * length for i in range(3)]
            t += move_t
            travel += length
            v = v2
        if v > 1e-6:
            logging.warning("cnc_motion: hold replan found no stop point")
            return False
        # Replace the tail of the motion queue
        ffi_lib.trapq_cnc_truncate(th.get_trapq(), cut_time)
        for (pt, move_t, start, r, sv, accel) in plan:
            th.trapq_append(th.get_trapq(), pt, 0., 0., move_t,
                            start[0], start[1], start[2], r[0], r[1], r[2],
                            sv, sv, accel)
        th.lookahead.reset()
        th._flush_lookahead()
        th.print_time = t
        th.commanded_pos[:3] = pos
        mq.note_mcu_movequeue_activity(t)
        self.replan_count += 1
        self._compute_refeed(cut_time, cut_pos, travel, pos)
        self.last_replan = {'cut_lead': round(cut_time - est, 3),
                            'stop_time': round(t - est, 3),
                            'stop_distance': round(travel, 3)}
        return True
    def _path_mode(self):
        for _, ax in self.printer.lookup_objects('cnc_axis'):
            if getattr(ax, 'path', False):
                return True
        return False
    def _compute_refeed(self, cut_time, cut_pos, travel, stop_pos):
        # Find the fed segment where motion now stops; everything after it
        # must be fed again on resume.
        k = 0
        while (k < len(self.fed) and self.fed[k]['end_time'] is not None
               and self.fed[k]['end_time'] <= cut_time):
            k += 1
        p = cut_pos
        remaining = travel
        j = k
        while j < len(self.fed):
            end = self.fed[j]['end']
            seg = math.sqrt(sum([(end[i] - p[i]) ** 2 for i in range(3)]))
            if remaining <= seg + 1e-6:
                break
            remaining -= seg
            p = end
            j += 1
        refeed = [(list(e['end']), e['speed'], e['rapid'], e['base_factor'],
                   e.get('ds', 0.)) for e in self.fed[j:]]
        del self.fed[j:]
        self.refeed = refeed + self.refeed
    # Hold / resume
    def request_hold(self, quiet=False):
        if self.hold_requested:
            return "Feed hold already active"
        self.hold_requested = True
        self.hold_count += 1
        self.hold_time = self.reactor.monotonic()
        self.standstill = False
        try:
            self._replan_hold(self.hold_time)
        except Exception:
            logging.exception("cnc_motion: hold replan failed")
            self.printer.invoke_shutdown("CNC feed hold replan failed")
            return "Feed hold failed - machine shut down"
        self.printer.send_event("cnc:feed_hold")
        print_stats = self.printer.lookup_object('print_stats', None)
        if (not quiet and print_stats is not None
                and self._sd_printing()):
            print_stats.note_pause()
        if self.state_timer is not None:
            self.reactor.update_timer(self.state_timer, self.reactor.NOW)
        return "Feed hold"
    def request_resume(self):
        if self.stop_requested:
            return "Cycle stop in progress"
        if not self.hold_requested:
            return "No feed hold active"
        self.hold_requested = False
        self.printer.send_event("cnc:feed_resume")
        print_stats = self.printer.lookup_object('print_stats', None)
        if print_stats is not None and self._sd_printing():
            print_stats.note_start()
        return "Resume"
    # Cycle stop: decelerate on the path, discard the rest, cancel the job
    def request_stop(self, kind='cycle'):
        if self.stop_requested:
            return "Cycle stop already in progress"
        sd = self.printer.lookup_object('virtual_sdcard', None)
        sd_loaded = sd is not None and sd.current_file is not None
        if not (self.hold_requested or self.active_moves or self.refeed
                or sd_loaded):
            # No motion, but a tool may still be on (manual M3): off
            self.printer.send_event("cnc:cycle_stop")
            return "Nothing to stop"
        if not self.hold_requested:
            msg = self.request_hold(quiet=(kind != 'cycle'))
            if not self.hold_requested:
                return msg
        self.stop_requested = True
        self.stop_kind = kind
        self.stop_count += 1
        self.refeed = []
        if sd is not None and sd.is_active():
            # Let the SD print loop exit after the current line returns
            sd.must_pause_work = True
        self.reactor.register_callback(self._finish_stop)
        return "Cycle stop"
    def _finish_stop(self, eventtime):
        sd = self.printer.lookup_object('virtual_sdcard', None)
        end = eventtime + STOP_TIMEOUT
        while eventtime < end:
            if self.printer.is_shutdown():
                return
            busy = self.active_moves or (sd is not None and sd.is_active())
            if not busy and not self._is_moving(eventtime):
                break
            eventtime = self.reactor.pause(eventtime + STATE_POLL_TIME)
        else:
            logging.warning("cnc_motion: cycle stop wait timed out")
        if sd is not None and sd.current_file is not None:
            sd.do_cancel()
        self.fed = []
        self.refeed = []
        self.hold_requested = self.stop_requested = False
        gcode_move = self.printer.lookup_object('gcode_move')
        gcode_move.reset_last_position()
        self.printer.send_event("cnc:cycle_stop")
        if self.stop_kind == 'cycle':
            self.printer.lookup_object('gcode').respond_info(
                "Cycle stop complete")
    def _sd_printing(self):
        sd = self.printer.lookup_object('virtual_sdcard', None)
        return sd is not None and sd.is_active()
    def _is_moving(self, eventtime):
        th = self.toolhead
        if th is None:
            return False
        est = self.cnc_toolhead.mcu.estimated_print_time(eventtime)
        return not th.special_queuing_state or est < th.print_time
    def _update_state(self, eventtime):
        # Detect standstill after a hold request
        if not self.hold_requested or self.standstill:
            return self.reactor.NEVER
        if not self._is_moving(eventtime):
            self.standstill = True
            self.held_time = eventtime
            self.last_hold_latency = eventtime - self.hold_time
            return self.reactor.NEVER
        return eventtime + STATE_POLL_TIME
    def get_state(self, eventtime):
        if self.stop_requested:
            return 'stopping'
        if self.jog_active:
            return 'jog'
        if self.hold_requested:
            return 'held' if self.standstill else 'hold'
        if self.active_moves or self._is_moving(eventtime):
            return 'run'
        return 'idle'
    def get_status(self, eventtime=None):
        if eventtime is None:
            eventtime = self.reactor.monotonic()
        return {
            'state': self.get_state(eventtime),
            'hold': self.hold_requested,
            'hold_count': self.hold_count,
            'stop_count': self.stop_count,
            'feed_override': round(self.gcode_move.speed_factor * 60. * 100.
                                   if self.gcode_move else 100., 1),
            'rapid_override': round(self.rapid_override * 100., 1),
            'last_hold_latency': round(self.last_hold_latency, 3),
            'last_replan': self.last_replan,
        }
    # Commands and endpoints
    cmd_CNC_HOLD_help = "Feed hold (smooth stop, program stays loaded)"
    def cmd_CNC_HOLD(self, gcmd):
        gcmd.respond_info(self.request_hold())
    cmd_CNC_RESUME_help = "Resume after a feed hold"
    def cmd_CNC_RESUME(self, gcmd):
        gcmd.respond_info(self.request_resume())
    def cmd_G0(self, gcmd):
        self.rapid_pending = True
        try:
            self.gcode_move.cmd_G1(gcmd)
        finally:
            self.rapid_pending = False
    def cmd_M220(self, gcmd):
        # Feed override in percent, clamped to the CNC range
        value = gcmd.get_float('S', 100., above=0.)
        value = min(self.max_feed_override,
                    max(self.min_feed_override, value))
        gm = self.gcode_move
        factor = value / (60. * 100.)
        gm.speed = gm._get_gcode_speed() * factor
        gm.speed_factor = factor
    cmd_CNC_RAPID_OVERRIDE_help = "Rapid (G0) override in percent (S=1..100)"
    def cmd_CNC_RAPID_OVERRIDE(self, gcmd):
        value = gcmd.get_float('S', None, minval=1., maxval=100.)
        if value is not None:
            self.rapid_override = value / 100.
        gcmd.respond_info("Rapid override %d%%"
                          % (round(self.rapid_override * 100.),))
    cmd_CNC_STOP_help = "Cycle stop: smooth stop and cancel the program"
    def cmd_CNC_STOP(self, gcmd):
        gcmd.respond_info(self.request_stop())
        sd = self.printer.lookup_object('virtual_sdcard', None)
        if sd is not None and sd.is_cmd_from_sd():
            # Called from the program itself: the SD loop must unwind first
            return
        # From the console: finish the stop before the next command runs
        eventtime = self.reactor.monotonic()
        while self.stop_requested and not self.printer.is_shutdown():
            eventtime = self.reactor.pause(eventtime + STATE_POLL_TIME)
    def _handle_web_stop(self, web_request):
        web_request.send({'result': self.request_stop()})
    def _handle_web_hold(self, web_request):
        web_request.send({'result': self.request_hold()})
    def _handle_web_resume(self, web_request):
        web_request.send({'result': self.request_resume()})
