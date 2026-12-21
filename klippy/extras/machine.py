# -*- coding: utf-8 -*-
# [machine] section: selects print mode or CNC mode
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# type: printer - nothing changes, Klipper print behaviour is untouched
# type: mill | plasma | laser - CNC mode (short, interruptible horizon)
# The sample configs (config/sample-*.cfg) carry a comment with every
# type and a short description - keep it in step with MACHINE_TYPES.
#
# endstops: False (CNC types only) tells the user interface that no limit
# switches are fitted yet: the Home button then explains it and offers to
# set the current position (SET_KINEMATIC_POSITION) instead of homing.
# Kinematics stay in the [printer] section for now.
# Modified 2026 by Lukáš Koprivňák - endstops option and status

MACHINE_TYPES = ['printer', 'mill', 'plasma', 'laser']

class Machine:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.machine_type = config.getchoice(
            'type', {t: t for t in MACHINE_TYPES}, 'printer')
        self.cnc = self.motion = self.resume = None
        self.endstops = True
        if self.machine_type != 'printer':
            self.endstops = config.getboolean('endstops', True)
            from . import cnc_toolhead
            self.cnc = cnc_toolhead.CncToolHead(config, self.machine_type)
            self.printer.add_object('cnc_toolhead', self.cnc)
            from . import cnc_motion
            self.motion = cnc_motion.CncMotion(config, self.cnc)
            self.printer.add_object('cnc_motion', self.motion)
            from . import cnc_jog
            self.jog = cnc_jog.CncJog(config, self.motion)
            self.printer.add_object('cnc_jog', self.jog)
            from . import cnc_coords
            self.coords = cnc_coords.CncCoords(config, self.motion)
            self.printer.add_object('cnc_coords', self.coords)
            from . import cnc_program
            self.program = cnc_program.CncProgram(config, self.motion,
                                                  self.coords)
            self.printer.add_object('cnc_program', self.program)
            from . import cnc_resume
            self.resume = cnc_resume.CncResume(config, self.motion)
            self.printer.add_object('cnc_resume', self.resume)
        else:
            # Options only valid in CNC mode must not be silently ignored
            for opt in ['commit_horizon', 'segment_ratio',
                        'min_segment_length', 'min_feed_override',
                        'max_feed_override', 'jog_speed', 'jog_timeout',
                        'offsets_file', 'check_on_start', 'endstops']:
                if config.get(opt, None) is not None:
                    raise config.error(
                        "Option '%s' in section [machine] requires a CNC"
                        " machine type" % (opt,))
    def is_cnc(self):
        return self.cnc is not None
    def get_status(self, eventtime=None):
        return {'type': self.machine_type, 'cnc_mode': self.is_cnc(),
                'endstops': self.endstops}

def load_config(config):
    return Machine(config)
