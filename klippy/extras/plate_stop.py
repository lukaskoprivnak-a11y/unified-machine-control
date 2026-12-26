# [plate_stop N]: a stop for the plate on the edge Y0 or X0
# (see machine_layout.py)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
from . import machine_layout


class PlateStop:
    def __init__(self, config):
        self.layout = machine_layout.get_layout(config)
        self.name = config.get_name().split(None, 1)[1]

    def get_status(self, eventtime=None):
        for s in self.layout.stops:
            if s['name'] == self.name:
                return dict(s)
        return {}


def load_config_prefix(config):
    return PlateStop(config)
