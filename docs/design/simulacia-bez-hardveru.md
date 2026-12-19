<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# Simulácia stroja bez hardvéru (virtuálne GPIO pre Linux MCU)

## Čo sa rozhodlo

Linux process MCU (`src/linux`) dostal voliteľnú možnosť `CONFIG_LINUX_GPIO_SIM`
("Use simulated GPIO (testing without hardware)" v `make menuconfig`).
Keď je zapnutá, namiesto `src/linux/gpio.c` sa prekladá `src/linux/gpio_sim.c`,
ktorý drží všetky GPIO linky len v pamäti:

- výstupy (step, dir, enable, `output_pin`) si iba pamätajú hodnotu,
- vstupy vracajú úroveň podľa nastaveného biasu: pull-up (`^`) = 1,
  pull-down alebo bez biasu = 0.

Vďaka tomu sa dá na PC alebo VM nakonfigurovať kompletný portálový stroj
(krokové motory, koncové spínače, výstup vretena) a cez Mainsail / Moonraker
posielať G-kód bez akejkoľvek dosky.

## Prečo

- Vývojová VM `cnc` nemá žiadne `/dev/gpiochip*`, pôvodný Linux MCU by pri
  prvom pine skončil chybou „GPIO chip device not found".
- **simulavr** (emulácia ATmega644p, ktorú opisuje `docs/Debugging.md`) beží na
  CPU i3-3240 asi 14× pomalšie ako reálny čas (200 ms simulácie trvá ~2,9 s),
  takže klippy s ním vôbec nenadviaže spojenie.
- Kernelový modul `gpio-sim` nie je v kerneli Debianu zapnutý. Dal sa preložiť
  ako externý modul, ale vyžaduje zásah do kernelu a nové preloženie pri každom
  update kernelu.
- Riešenie v userspace je malé, nezávislé od kernelu a použiteľné aj
  v automatických testoch (`test/klippy/linux_gpio_sim.test`).

## Alternatívy

| Možnosť | Prečo nie |
|---|---|
| simulavr | príliš pomalý na tomto hardvéri |
| kernelový modul gpio-sim | zásah do kernelu, údržba pri updatoch |
| klippy v režime `-o` (batch) | nedá sa ovládať cez Moonraker/Mainsail |

## Obmedzenia

- Koncové spínače s pull-up sú stále „zopnuté". Preto má simulovaný konfig
  `homing_retract_dist: 0`. Homing iba nastaví polohu, druhý dotyk by hlásil chybu.
- Linux MCU na pomalej VM potrebuje real-time prioritu (`klipper.elf -r`,
  v systemd `LimitRTPRIO=99`) a nízky počet krokov za sekundu. Ukážkový konfig
  preto používa `microsteps: 2`, inak hrozí „Stepper too far in past".
- Vstupy sa dajú meniť zvonka príkazom MCU `gpio_sim_set` (modul `[sim_io]`,
  príkazy `SIM_INPUT` a `SIM_ARC`, pozri `k8-horak.md`).

## Zásah do pôvodného kódu Klippera

Iba `src/linux/Kconfig` (nová voľba) a `src/linux/Makefile` (výber súboru).
Pôvodný `gpio.c` je nezmenený, takže zlučovanie s upstreamom zostáva jednoduché.

## Súbory

- `src/linux/gpio_sim.c`: implementácia
- `config/sample-linux-gpio-sim.cfg`: ukážkový stroj 1000 × 600 mm
- `test/configs/linuxprocess-gpiosim.config`: kompilačný test v CI
- `test/klippy/linux_gpio_sim.test` + `.cfg`: test homingu, pohybov a výstupu
