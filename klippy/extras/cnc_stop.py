# -*- coding: utf-8 -*-
# CNC mode: the exception that ends a cycle on a cycle stop
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# A module of its own without imports: the modules that only catch it do
# not need the motion code (and its C helper).

class CycleStop(Exception):
    pass
