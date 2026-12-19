// Simulated GPIO for the Linux process MCU (no hardware required)
//
// Drop-in replacement for gpio.c selected by CONFIG_LINUX_GPIO_SIM. All
// lines live in memory, so steppers, endstops and output pins can be
// configured on a PC or VM without any /dev/gpiochip device. Outputs only
// store their value. Inputs return the level implied by the configured
// bias: pull-up reads 1, pull-down or no bias reads 0. The host can
// change an input level with the gpio_sim_set command (sim_io module).
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

#include "command.h" // shutdown
#include "gpio.h" // gpio_out_write
#include "internal.h" // GPIO
#include "sched.h" // sched_shutdown

DECL_ENUMERATION_RANGE("pin", "gpio0", GPIO(0, 0), MAX_GPIO_LINES);
DECL_ENUMERATION_RANGE("pin", "gpiochip0/gpio0", GPIO(0, 0), MAX_GPIO_LINES);
DECL_ENUMERATION_RANGE("pin", "gpiochip1/gpio0", GPIO(1, 0), MAX_GPIO_LINES);
DECL_ENUMERATION_RANGE("pin", "gpiochip2/gpio0", GPIO(2, 0), MAX_GPIO_LINES);
DECL_ENUMERATION_RANGE("pin", "gpiochip3/gpio0", GPIO(3, 0), MAX_GPIO_LINES);

struct gpio_line {
    uint8_t state;
};
static struct gpio_line gpio_lines[4 * MAX_GPIO_LINES];

static struct gpio_line *
lookup_line(uint32_t pin)
{
    if (pin >= ARRAY_SIZE(gpio_lines))
        shutdown("Not a valid simulated GPIO pin");
    return &gpio_lines[pin];
}

struct gpio_out
gpio_out_setup(uint32_t pin, uint8_t val)
{
    struct gpio_out g = { .line = lookup_line(pin) };
    gpio_out_reset(g, val);
    return g;
}

void
gpio_out_reset(struct gpio_out g, uint8_t val)
{
    g.line->state = !!val;
}

void
gpio_out_write(struct gpio_out g, uint8_t val)
{
    g.line->state = !!val;
}

void
gpio_out_toggle_noirq(struct gpio_out g)
{
    g.line->state = !g.line->state;
}

void
gpio_out_toggle(struct gpio_out g)
{
    gpio_out_toggle_noirq(g);
}

struct gpio_in
gpio_in_setup(uint32_t pin, int8_t pull_up)
{
    struct gpio_in g = { .line = lookup_line(pin) };
    gpio_in_reset(g, pull_up);
    return g;
}

void
gpio_in_reset(struct gpio_in g, int8_t pull_up)
{
    g.line->state = pull_up > 0;
}

uint8_t
gpio_in_read(struct gpio_in g)
{
    return g.line->state;
}

// Test hook: set the level of a simulated line from the host (arc OK,
// probe, buttons, E-stop input). Only exists in the simulated build, so
// a real MCU never accepts it.
void
command_gpio_sim_set(uint32_t *args)
{
    struct gpio_line *line = lookup_line(args[0]);
    line->state = !!args[1];
}
DECL_COMMAND_FLAGS(command_gpio_sim_set, HF_IN_SHUTDOWN,
                   "gpio_sim_set pin=%u value=%c");
