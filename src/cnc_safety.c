// MCU side safety inputs: shut the MCU down when an input becomes active
//
// An E-stop input (or a series chain of hard limit switches) is sampled
// by a timer on the MCU itself. When it reads active twice in a row the
// MCU enters shutdown: steppers stop and every output goes to its
// shutdown value (torch relay off). This does not depend on the host,
// but it is no replacement for the hardware E-stop circuit, which must
// cut the power on its own.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

#include "basecmd.h" // oid_alloc
#include "board/gpio.h" // struct gpio_in
#include "board/misc.h" // timer_read_time
#include "command.h" // DECL_COMMAND
#include "sched.h" // struct timer

enum { SI_ESTOP = 0, SI_LIMIT = 1 };

struct safety_input {
    struct timer time;
    struct gpio_in pin;
    uint32_t rest_ticks;
    uint8_t invert, kind, count;
};

static uint_fast8_t
safety_input_event(struct timer *t)
{
    struct safety_input *si = container_of(t, struct safety_input, time);
    uint8_t active = gpio_in_read(si->pin) ^ si->invert;
    if (active) {
        if (++si->count >= 2) {
            if (si->kind == SI_LIMIT)
                shutdown("Hard limit switch triggered");
            shutdown("E-stop input active");
        }
    } else {
        si->count = 0;
    }
    si->time.waketime += si->rest_ticks;
    return SF_RESCHEDULE;
}

void
command_config_safety_input(uint32_t *args)
{
    struct safety_input *si = oid_alloc(
        args[0], command_config_safety_input, sizeof(*si));
    si->pin = gpio_in_setup(args[1], args[2]);
    si->invert = !!args[3];
    si->kind = args[4];
    si->rest_ticks = args[5];
    if (!si->rest_ticks)
        shutdown("Invalid safety input rate");
    si->time.func = safety_input_event;
    si->time.waketime = timer_read_time() + si->rest_ticks;
    sched_add_timer(&si->time);
}
DECL_COMMAND(command_config_safety_input,
             "config_safety_input oid=%c pin=%u pull_up=%c invert=%c"
             " kind=%c rest_ticks=%u");
