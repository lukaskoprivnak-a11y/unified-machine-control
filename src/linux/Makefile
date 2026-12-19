# Additional linux build rules
# Modified 2026 by Lukáš Koprivňák - select simulated GPIO via CONFIG_LINUX_GPIO_SIM

dirs-y += src/linux src/generic

src-y += linux/main.c linux/timer.c linux/console.c linux/watchdog.c
src-y += linux/pca9685.c linux/spidev.c linux/analog.c linux/hard_pwm.c
src-y += linux/i2c.c generic/crc16_ccitt.c generic/alloc.c
ifeq ($(CONFIG_LINUX_GPIO_SIM),y)
src-y += linux/gpio_sim.c
else
src-y += linux/gpio.c
endif
src-y += linux/sensor_ds18b20.c

CFLAGS_klipper.elf += -lutil -lrt -lpthread

flash: $(OUT)klipper.elf
	@echo "  Flashing"
	$(Q)sudo ./scripts/flash-linux.sh $(OUT)
