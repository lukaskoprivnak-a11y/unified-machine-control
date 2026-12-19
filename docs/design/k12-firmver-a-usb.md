<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K12: Prvý test s VM cez USB, firmvér pre Mantu a návrat späť

Stav: **postup pripravený, nič sa nevykonalo**. Každý krok mimo
repozitára (Proxmox, skupiny používateľa, nahratie firmvéru) robí LuKo
alebo Claude **až po jeho potvrdení v danom momente**.

Prvý test ide **bez CM4**: Manta je napájaná z 24 V a jej USB-C je
pripojené k Proxmox hostiteľovi; port sa prepošle do VM `cnc`. Na VM
beží rovnaké Unimo ako dnes v simulácii, len `[mcu]` ukazuje na dosku.

## 1. Pripojenie dosky

1. Manta bez driverov a bez motorov, na stole, napájanie **24 V**.
2. Prepojka **VUSB rozpojená** (doska sa nenapája z USB a nenapája
   hostiteľa).
3. USB-C kábel (dátový, krátky, s feritom) z Manty do USB portu
   Proxmox hostiteľa. Ak už je na doske CM4, USB-C test s VM nerobiť
   (USB-C je pri CM4 v režime pre nahrávanie eMMC).

## 2. USB passthrough v Proxmoxe

Na Proxmox hostiteľovi (shell hostiteľa alebo web GUI):

1. Zistiť zariadenie: `lsusb`
   - dnešný firmvér BTT/Klipper: `1d50:614e OpenMoko, Inc. stm32h723xx`
     (alebo iné ID výrobcu dosky),
   - režim DFU (BOOT + RESET): `0483:df11 STMicroelectronics STM Device
     in DFU Mode`.
2. **Prepošli port, nie ID zariadenia.** Doska pri nahrávaní mení ID
   (Klipper → DFU → Klipper); pri prepojení portu ostane vo VM vždy.
   - GUI: VM `cnc` → Hardware → Add → USB Device → **Use USB Port** →
     vybrať port, kde je Manta (podľa `lsusb -t` / popisu) → Add.
   - CLI: `qm set <VMID> -usb0 host=<bus>-<port>` (napr. `host=1-4`;
     číslo zistí `lsusb -t`).
3. USB zariadenia sa do bežiacej VM pridajú za chodu (predvolený
   hotplug obsahuje USB); ak nie, VM reštartovať.

## 3. Overenie vo VM `cnc`

```
lsusb                                  # zariadenie Manty
ls -l /dev/serial/by-id/               # usb-Klipper_stm32h723xx_...-if00
sudo dmesg | tail -20                  # cdc_acm ... ttyACM0
groups                                 # musí obsahovať dialout
```

- Používateľ `luko` dnes **nie je v skupine `dialout`** – pred testom
  (po súhlase): `sudo usermod -aG dialout luko` a odhlásiť/prihlásiť
  (služba `klipper` beží ako `luko`).
- Režim DFU: podržať **BOOT**, stlačiť **RESET**, pustiť BOOT. Potom
  `lsusb` ukáže `0483:df11` a `sudo dfu-util -l` vypíše oblasti flash.
  Návrat z DFU: RESET (bez BOOT).

Ak sa doska nezobrazí: iný kábel (len nabíjací kábel nemá dáta), iný port
hostiteľa, `dmesg` na hostiteľovi, prepojka VUSB, doska napájaná z 24 V.

## 4. Nastavenia firmvéru (make menuconfig)

Podľa manuálu BTT (kapitola „Compile MCU Firmware“) – overené
kompiláciou z tohto repozitára (2026-12-12), **bez nahratia**:

| Voľba | Hodnota |
|---|---|
| Enable extra low-level configuration options | áno |
| Micro-controller Architecture | STMicroelectronics STM32 |
| Processor model | STM32H723 |
| Bootloader offset | **128KiB bootloader** (aplikácia od 0x08020000) |
| Clock Reference | **25 MHz crystal** |
| Communication interface | **USB (on PA11/PA12)** |
| GPIO pins to set at micro-controller startup | `PC14,PE4,PE0,PB6,PG15` (EN driverov = voľné) |

Tieto voľby sú uložené v `config/firmware-manta-m8p-v2-usb.config`:

```
cd ~/projekty/unified-machine-control
cp config/firmware-manta-m8p-v2-usb.config .config
make olddefconfig
make            # -> out/klipper.bin (~47 kB), out/klipper.dict
```

Rovnaký firmvér platí pre test s VM aj neskôr s CM4: MCU je pripojené
na interný USB hub dosky, CM4 ho vidí ako `/dev/serial/by-id/...`
(na CM4 treba zapnúť USB, pozri `k12-instalator.md`). CAN (PD0/PD1) nie
je potrebný – hlavové dosky stôl nemá.

Pozor: priečinok `out/` v repozitári používa aj simulovaná MCU na VM.
Pre Mantu stavať do vlastného priečinka:

```
make OUT=out-manta/ KCONFIG_CONFIG=.config-manta olddefconfig
make OUT=out-manta/ KCONFIG_CONFIG=.config-manta
```

## 5. Nahratie krok za krokom (iba po potvrdení LuKa)

Doska má v pamäti flash **bootloader BTT** (0x08000000, 128 KiB) a za ním
aplikáciu. Okrem toho má STM32 v systémovej pamäti **ROM DFU**, ktorý
sa nedá zmazať – doska sa preto dá vždy obnoviť.

1. **Záloha celej flash** (1 MiB, bootloader aj pôvodný firmvér):
   ```
   # doska v DFU (BOOT + RESET)
   sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:0x100000 \
       -U manta-zaloha-$(date +%F).bin
   sha256sum manta-zaloha-*.bin
   ```
   Zálohu uložiť mimo VM (snapshot VM ju neochráni, ak sa VM vráti).
   Ak čítanie zlyhá (ochrana proti čítaniu), **nepokračovať** a ozvať sa.
2. **Zostaviť** firmvér (kap. 4) a skontrolovať `out-manta/klipper.bin`.
3. **Nahrať** iba aplikáciu (bootloader ostane):
   ```
   sudo dfu-util -d 0483:df11 -a 0 -s 0x08020000:leave \
       -D out-manta/klipper.bin
   ```
   (to isté robí `make OUT=out-manta/ KCONFIG_CONFIG=.config-manta flash
   FLASH_DEVICE=0483:df11`).
4. **Overiť**: `ls /dev/serial/by-id/` → `usb-Klipper_stm32h723xx_…`;
   ID zapísať do `[mcu] serial:` v konfigu; `FIRMWARE_RESTART`; v
   `klippy.log` „Loaded MCU 'mcu' … stm32h723“.
5. Ďalšie aktualizácie, keď Klipper beží: `make … flash
   FLASH_DEVICE=/dev/serial/by-id/usb-Klipper_stm32h723xx_…-if00` –
   Klipper sám prepne dosku do DFU.

## 6. Návrat späť

| Situácia | Postup |
|---|---|
| Chcem pôvodný firmvér | DFU → `sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:leave -D manta-zaloha-….bin` (zapíše celú flash zo zálohy) |
| Poškodený bootloader, bez zálohy | DFU → bootloader z repozitára BTT: `sudo dfu-util -d ,0483:df11 -R -a 0 -s 0x8000000:leave -D M8P_V2_H723_bootloader.bin`, potom kap. 5 krok 3 |
| Doska sa neozýva | ROM DFU funguje vždy: BOOT + RESET, `lsusb` → `0483:df11` |
| Stôl naspäť na FluidNC | zapojenie cez konektory (zásada z konfigu simulácie) – káble driverov a snímačov sa preložia späť na Doberman ESP32, Manta sa nemení |
| Unimo na VM naspäť na simuláciu | `[mcu] serial: /tmp/klipper_host_mcu` (pôvodný `printer.cfg` je v zálohe konfigu Studia) |

## 7. Čo test s VM overí

- spojenie s MCU, `FIRMWARE_RESTART`, teplota MCU v Studiu,
- vstupy (snímače, E-stop, tlačidlá, Arc OK) cez Studio bez motorov,
- výstup relé horáka **s odpojeným horákom** (len cievka / LED),
- STEP/DIR/EN na osciloskope alebo LED pred pripojením TB6600.

Ďalej pokračuje testovací plán `k12-testovaci-plan.md`.
