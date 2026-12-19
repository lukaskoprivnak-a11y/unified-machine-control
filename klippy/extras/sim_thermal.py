# -*- coding: utf-8 -*-
# Simulated temperature sensor for heaters (testing without hardware)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# A heater with "sensor_type: sim_thermal" reads its temperature from a
# simple thermal model driven by its own PWM output:
#   dT/dt = power * heat_rate - (T - ambient) / time_constant
# so PID control, heat up times, M109/M190 waits and the temperature
# graph of the interface can be tested on the simulated printer. Only
# works with a simulated MCU (CONFIG_LINUX_GPIO_SIM), like [sim_io].
#
# [extruder]
# sensor_type: sim_thermal
# sim_heat_rate: 4          # [degC/s] at full power, near ambient
# sim_time_constant: 80     # [s] cooling; full power settles at
#                           #  ambient + heat_rate * time_constant
# sim_ambient: 25
# sim_start: 25             # temperature at start

REPORT_TIME = 0.300
SIM_CMD = "gpio_sim_set pin=%u value=%c"

class SimThermal:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        self.name = config.get_name().split()[-1]
        self.heat_rate = config.getfloat('sim_heat_rate', 4., above=0.)
        self.tau = config.getfloat('sim_time_constant', 80., above=0.)
        self.ambient = config.getfloat('sim_ambient', 25.)
        self.temp = config.getfloat('sim_start', self.ambient)
        self.callback = None
        self.heater = None
        self.mcu = None
        self.last_time = None
        self.timer = self.reactor.register_timer(self._update)
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
    # Sensor interface used by heaters.py
    def setup_callback(self, temperature_callback):
        self.callback = temperature_callback
    def get_report_time_delta(self):
        return REPORT_TIME
    def setup_minmax(self, min_temp, max_temp):
        pass
    def _handle_connect(self):
        self.mcu = self.printer.lookup_object('mcu')
        if self.mcu.try_lookup_command(SIM_CMD) is None:
            raise self.printer.config_error(
                "sensor_type sim_thermal (%s) needs a simulated MCU"
                " (CONFIG_LINUX_GPIO_SIM)" % (self.name,))
        pheaters = self.printer.lookup_object('heaters')
        for heater in pheaters.heaters.values():
            if heater.sensor is self:
                self.heater = heater
        self.reactor.update_timer(self.timer, self.reactor.NOW)
    def _update(self, eventtime):
        if self.last_time is not None and self.heater is not None:
            dt = min(eventtime - self.last_time, 1.)
            power = self.heater.last_pwm_value
            if self.printer.is_shutdown():
                power = 0.
            self.temp += (power * self.heat_rate
                          - (self.temp - self.ambient) / self.tau) * dt
        self.last_time = eventtime
        if self.callback is not None:
            read_time = self.mcu.estimated_print_time(eventtime)
            self.callback(read_time, self.temp)
        return eventtime + REPORT_TIME

def load_config(config):
    pheaters = config.get_printer().load_object(config, "heaters")
    pheaters.add_sensor_factory("sim_thermal", SimThermal)
