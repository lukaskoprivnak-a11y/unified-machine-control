# [chuck]: the rotary axis A with its chuck (see machine_layout.py)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
from . import machine_layout


class Chuck:
    def __init__(self, config):
        self.layout = machine_layout.get_layout(config)

    def get_status(self, eventtime=None):
        return dict(self.layout.chuck or {})


def load_config(config):
    return Chuck(config)
