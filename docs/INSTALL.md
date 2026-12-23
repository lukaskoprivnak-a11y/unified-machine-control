<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# Inštalácia Unimo / Installing Unimo

Slovensky: [nižšie](#slovensky) · English: [below](#english)

Unimo is an independent project based on Klipper (GPL v3). The name is
temporary. / Unimo je nezávislý projekt založený na Klipperi (GPL v3).
Názov je dočasný.

---

## Slovensky

Návod pre **Raspberry Pi 4 (aj s 1 GB RAM)** alebo 5. Počítač (Debian)
nájdeš v časti [Debian / PC](#debian--pc). Obrázky sú vlastné schémy,
okná programov sa môžu v novších verziách mierne líšiť.

### Čo potrebuješ

- Raspberry Pi 4 (1 GB stačí) so zdrojom 5 V / 3 A,
- microSD kartu 16 GB alebo väčšiu a čítačku kariet,
- sieťový kábel alebo WiFi,
- počítač na zápis karty (Windows, macOS alebo Linux).

Dosku (napr. Manta M8P v2) netreba mať pripojenú: sprievodca sa spustí aj
bez nej a dosku pripojíš neskôr cez USB.

### 1. Stiahni Raspberry Pi Imager

![Stiahnutie Imagera](img/install/01-download.svg)

Na <https://www.raspberrypi.com/software/> stiahni Imager pre svoj systém
(Windows, macOS, Linux), nainštaluj ho a spusti.

### 2. Vyber zariadenie, systém a kartu

![Výber systému](img/install/02-choose-os.svg)

- Zariadenie: **Raspberry Pi 4** (alebo 5).
- Systém: **Raspberry Pi OS (other)** → **Raspberry Pi OS Lite (64-bit)**
  (Bookworm). Nevyberaj verziu s desktopom.
- Úložisko: tvoja microSD karta. Skontroluj veľkosť, karta sa vymaže.

### 3. Nastav systém pred zápisom (WiFi, SSH, používateľ)

![Nastavenia](img/install/03-settings.svg)

V Imageri stlač **Edit settings** (v novších verziách sú to kroky
prispôsobenia) a nastav:

- názov počítača (hostname): `unimo`,
- používateľa a heslo (napr. `pi` a tvoje heslo, **zapamätaj si ich**),
- WiFi: názov siete, heslo a krajinu `SK` (pri kábli netreba),
- časové pásmo a klávesnicu,
- v časti Services zapni **Enable SSH** s prihlásením heslom.

Ulož a potvrď **Yes** (použiť nastavenia) a **Yes** (vymazať kartu).

### 4. Zapíš kartu

![Zápis](img/install/04-write.svg)

Počkaj na „Write successful“ a kartu vyber.

### 5. Prvé spustenie

![Prvé spustenie](img/install/05-first-boot.svg)

Vlož kartu do Raspberry Pi, pripoj sieťový kábel (ak nepoužívaš WiFi) a
zapni napájanie. Počkaj **2 až 3 minúty**: pri prvom štarte sa systém
nastaví a raz sa reštartuje.

Adresu zariadenia zistíš v zozname klientov routera, alebo skús
`ping unimo.local`.

### 6. Spusti inštaláciu jedným príkazom

![Inštalácia](img/install/06-install.svg)

Z počítača sa prihlás cez SSH (Windows 10/11, macOS aj Linux majú príkaz
`ssh` v termináli):

```
ssh pi@unimo.local
```

Spusti inštaláciu (jeden príkaz):

```
curl -fsSL https://raw.githubusercontent.com/lukaskoprivnak-a11y/unified-machine-control/v0.2.10-rc/scripts/get-unimo.sh | bash
```

Skript skontroluje systém, stiahne Unimo a nainštaluje jadro (Unimo Core),
API server (Link) aj webové rozhranie (Studio) a nastaví systemd služby,
ktoré sa spustia samy po každom zapnutí. Skript sa dá bezpečne spustiť
opakovane (pokračuje a upratuje po prerušenom behu). Na 1 GB RAM zapne
komprimovaný swap (zram; ak ho systém už má, ako Pi OS Trixie, nechá ho) a vypne nepotrebné služby. Režim celej obrazovky (kiosk) sa
zapne len keď je pripojený monitor a systém má desktop. Trvá to 10 až 30
minút. Na konci vypíše adresu, napr. `http://192.168.1.50/`.

Po inštalácii sa raz odhlás a prihlás (skupina `dialout` pre USB dosku),
alebo reštartuj: `sudo reboot`.

### 7. Otvor adresu a prejdi sprievodcom

![Otvorenie](img/install/07-open.svg)

V prehliadači na počítači alebo telefóne v tej istej sieti otvor vypísanú
adresu. Pri prvom otvorení sa spustí sprievodca (12 krokov): vytvoríš účet
Správcu, vyberieš typ stroja, dosku, osi, koncáky a periférie a dostaneš
hotový `machine.cfg`. Nič sa nezapíše na dosku bez tvojho potvrdenia.
Heslo Správcu má **iba číslice (8 až 12)**, lebo prihlasovacie pole má
číselnú klávesnicu. Zabudnuté heslo alebo účty zo staršej verzie:
`~/unified-machine-control/scripts/reset-access.sh` (zmaže iba účty,
záloha sa ukladá, návrat `--restore`); sprievodca sa spustí znova.

### 8. Pripoj dosku BTT a nahraj firmvér

Robí sa to v sprievodcovi, v kroku 11 „Pripojenie dosky a nahratie
firmvéru“ (config uložíš v kroku 10). Nič sa nenahrá samo, každý zápis potvrdzuješ ty.

1. Dosku (napr. Manta M8P v2) pripoj USB-C káblom (dátovým, nie iba
   nabíjacím) k Raspberry Pi. Stroj nechaj bez pohonu a bez
   nebezpečného zapojenia (vreteno, plazma, ohrev vypnuté).
2. V kroku 10 ulož config, v kroku 11 stlač „Skompilovať firmvér“.
   Kompilácia na malom Pi trvá niekoľko minút.
3. Uveď dosku do režimu DFU (BOOT jumper alebo tlačidlo podľa návodu
   dosky) a stlač „Hľadať dosku“. Doska sa zobrazí ako zariadenie
   `0483:df11` (overíš aj príkazom `lsusb`).
4. Stlač „Nahrať na dosku“ a potvrď okno. Počas zápisu neodpájaj USB ani
   napájanie. Potom vyber BOOT jumper, dosku reštartuj a v kroku „Zistiť
   adresu dosky“ ju nájdi (`/dev/serial/by-id/…`).

Manta M8P v2: USB-C **nevedie** na STM32. Podľa schémy BTT ide cez prepínač
„UART to USB“ na mostík CH340E (konzola CM4, v `lsusb` `1a86:7523`) alebo
(prepínač USB-OTG) na CM4. USB STM32 ide len na USB hub dosky, ktorého výstup
vedie iba do pätice CM4/CB1. Bez CM4 sa preto `0483:df11` ani Klipper cez USB-C
nezobrazí. Možnosti: osaď CM4/CB1 (zamýšľaný spôsob), alebo UART (USART1,
PA10/PA9 na hlavičke TFT, GPIO14/15 externého Pi, firmvér
`config/firmware-manta-m8p-v2-uart.config`, v `machine.cfg` `serial:
/dev/ttyAMA0`, `baud: 250000`), alebo CAN. Bootloader/firmvér do STM32 bez CM4:
SD karta (`klipper.bin` premenuj na `firmware.bin`, doska musí mať bootloader
BTT) alebo SWD.

**Manta M8P v2 bez CM4 cez UART (stm32flash).** V sprievodcovi (krok 11)
zvoľ „UART“. Postup:
1. Vypni 24 V aj Pi. Prepoj Pi pin 8 (GPIO14, TX) → PA10, pin 10 (GPIO15,
   RX) → PA9, pin 6 (GND) → GND hlavičky TFT. +5V nezapájaj (logika 3,3 V).
2. Na Pi spusti `scripts/enable-pi-uart.sh` (zálohuje `config.txt` a
   `cmdline.txt`, pridá `enable_uart=1`, `dtoverlay=disable-bt`, vypne
   sériovú konzolu) a `sudo reboot`. Kontrola: `ls -l /dev/serial0
   /dev/ttyAMA0`. Návrat: `scripts/enable-pi-uart.sh --undo` a reštart.
   `--dry-run` iba ukáže zmeny.
3. Skompiluj firmvér (USART1, bez bootloadera, adresa 0x08000000).
4. Podrž BOOT, stlač a pusť RESET, pusti BOOT a stlač „Skontrolovať
   spojenie“ (iba čítanie). Až potom sa odomkne „Nahrať na dosku“, ktoré
   pred zápisom žiada potvrdenie.
Upozornenie: zápis na 0x08000000 zmaže bootloader BTT, SD aktualizácia
potom nejde. Pri neskoršom prechode na CM4/CB1 nahraj bootloader
(`M8P_V2_H723_bootloader.bin`) cez DFU a potom USB firmvér s offsetom
128 KiB. `stm32flash` 0.7 z Debianu STM32H723 (id 0x483) nepozná:
inštalátor preto zostaví novší upstream (pripnutý commit) cez
`scripts/install-stm32flash.sh` (`--user`, `--remove`). Zápis na dosku cez
UART zatiaľ nie je overený na hardvéri (kontrola spojenia áno). ROM
bootloader STM32H7 po čítaní „zje“ prvých 32 B ďalšieho 256 B bloku (chyba
potvrdená ST), preto sprievodca zapíše všetky bloky bez `-v`, potom prečíta
celý obraz späť, porovná ho a až potom spustí program.

Vrátenie: doska sa dá vždy znova uviesť do DFU a nahrať iný firmvér.
Skompilovať firmvér vopred môžeš aj z príkazového riadka:
`scripts/install-unimo.sh --build-firmware` (iba kompiluje, nenahráva).

### Možnosti inštalácie

Za príkaz pridaj `-s -- <voľby>`:

```
curl -fsSL <adresa>/get-unimo.sh | bash -s -- --static-ip 192.168.1.50/24 --gateway 192.168.1.1
```

Voľby (`scripts/install-unimo.sh --help`): `--cm4` (CM4 priamo na Mante),
`--static-ip`, `--backend fluidnc --fluidnc-host <ip>` (doska FluidNC),
`--kiosk` / `--no-kiosk`, `--low-memory` / `--no-low-memory`, `--dry-run`
(len vypíše, čo by urobil).

### Kiosk: Studio na lokálnom monitore s dotykom

Na Raspberry Pi OS Lite (bez desktopu) sa Studio dá zobraziť na celú
obrazovku pripojeného monitora (cage + chromium, odľahčené pre 1 GB RAM).
Inštalátor to zapne sám, keď nájde monitor alebo USB dotykovú obrazovku.
Redukcia HDMI na VGA bez EDID monitor nehlási, preto ho vynútiš:

```
cd ~/unified-machine-control && ./scripts/install-kiosk.sh --mode 1280x1024
sudo reboot
```

`--mode` zapíše pevné rozlíšenie do `cmdline.txt` (`video=HDMI-A-1:…D`,
zapne konektor aj bez monitora). Ak je monitor v druhom micro HDMI porte (ďalej od USB-C), pridaj `--hdmi HDMI-A-2`; druhý port sa vypne, inak by cage rozťahoval stránku cez dva výstupy a videl by si len polovicu.
Ak je dotyk otočený, použi `--touch-rotate 90` (alebo 180, 270).
Kurzor: s dotykovou obrazovkou sa nezobrazí nikdy, lebo niektoré dotykové
obrazovky sa hlásia aj ako myš. Bez dotyku sa ukáže, až keď pohneš myšou.
`--no-hide-cursor` ho nechá zobrazený vždy.

**Vypnúť kiosk aj grafiku natrvalo** (aktualizácie zo Studia ich nezapnú):

```
cd ~/unified-machine-control
./scripts/install-kiosk.sh --remove
./scripts/install-plymouth.sh --remove
sudo systemctl set-default multi-user.target
sudo reboot
```

Samotné `systemctl disable` nestačí, aktualizácia kiosk reštartuje. Pri ručnom
`install-unimo.sh` pridaj `--no-kiosk`. **Vrátiť späť:**

```
cd ~/unified-machine-control
./scripts/install-kiosk.sh --mode 1280x1024 $(cat ~/.config/unimo/kiosk-args 2>/dev/null)
./scripts/install-plymouth.sh
sudo reboot
```

Záznam: `journalctl -u unimo-kiosk -b`.

### Rýchlejší štart malého Pi

Na Pi 4 s 1 GB a pomalým USB diskom pomôže `./scripts/tune-pi.sh`: vypne
čakanie na sieť pri štarte (asi 6 s), cloud-init po prvom spustení (asi 8 s,
len ak sú sieťové nastavenia uložené natrvalo), upower a nastaví výkonový
režim procesora. Všetko sa vráti príkazom `./scripts/tune-pi.sh --undo`.
Najväčší vplyv na odozvu má samotný disk: USB 2.0 kľúč je veľmi pomalý
na náhodné zápisy, SSD na USB 3 alebo kvalitná SD karta (A1/A2) je
citeľne rýchlejšia.

### Aktualizácia a odinštalovanie

Aktualizácia Studia ide cez Nastavenia → Aktualizácie (inštalátor ju
nastaví do `moonraker.conf`; staršiu inštaláciu doplníš tak, že
inštalátor spustíš znova). Jadro a API server sa aktualizujú skriptom
`scripts/get-unimo.sh`. Skript môžeš
spustiť znova, je bezpečné ho opakovať a nikdy neprepíše existujúci
`machine.cfg`.

### Ak niečo nejde

- **Nenájdem adresu:** pozri zoznam zariadení v routeri; názov `unimo`.
- **SSH odmieta heslo:** v Imageri si skontroluj meno a heslo (krok 3).
- **Stránka sa neotvára:** `systemctl status nginx moonraker unimo-core`
  a logy v `~/printer_data/logs/`.
- **Jadro hlási chybu spojenia s MCU:** to je normálne, kým nie je doska
  pripojená a nastavená; sprievodca funguje aj tak.

### Debian / PC

Na Debiane 12 alebo 13 (64-bit) spusti ten istý príkaz v termináli.
Potrebuješ používateľa so `sudo`. Obraz ISO pre PC je naplánovaný neskôr.

---

## English

This guide is for a **Raspberry Pi 4 (1 GB is enough)** or 5. For a PC
(Debian) see [Debian / PC](#debian--pc-1). The pictures are our own
diagrams; the windows of the programs may differ a little in newer
versions.

### What you need

- Raspberry Pi 4 (1 GB is enough) with a 5 V / 3 A power supply,
- a microSD card of 16 GB or more and a card reader,
- a network cable or Wi-Fi,
- a computer to write the card (Windows, macOS or Linux).

The control board (for example Manta M8P v2) does not have to be
connected: the wizard starts without it and you connect the board later
over USB.

### 1. Download Raspberry Pi Imager

![Download](img/install/01-download.svg)

Get Imager for your system from <https://www.raspberrypi.com/software/>,
install and start it.

### 2. Choose device, system and card

![Choose system](img/install/02-choose-os.svg)

- Device: **Raspberry Pi 4** (or 5).
- System: **Raspberry Pi OS (other)** → **Raspberry Pi OS Lite (64-bit)**
  (Bookworm). Do not choose the desktop version.
- Storage: your microSD card. Check the size, the card is erased.

### 3. Customise before writing (Wi-Fi, SSH, user)

![Settings](img/install/03-settings.svg)

In Imager press **Edit settings** (newer versions show customisation
steps) and set:

- hostname: `unimo`,
- user name and password (for example `pi` and your password,
  **remember them**),
- Wi-Fi: network name, password and country `SK` (not needed with a
  cable),
- time zone and keyboard,
- under Services turn on **Enable SSH** with password authentication.

Save, then confirm **Yes** (use settings) and **Yes** (erase the card).

### 4. Write the card

![Write](img/install/04-write.svg)

Wait for "Write successful" and remove the card.

### 5. First start

![First start](img/install/05-first-boot.svg)

Put the card in the Raspberry Pi, plug in the network cable (unless you
use Wi-Fi) and power it on. Wait **2 to 3 minutes**: on the first start
the system sets itself up and reboots once.

Find the address in the client list of your router, or try
`ping unimo.local`.

### 6. Run the install command

![Install](img/install/06-install.svg)

From your computer log in over SSH (Windows 10/11, macOS and Linux have
`ssh` in the terminal):

```
ssh pi@unimo.local
```

Run the installation (one command):

```
curl -fsSL https://raw.githubusercontent.com/lukaskoprivnak-a11y/unified-machine-control/v0.2.10-rc/scripts/get-unimo.sh | bash
```

The script checks the system, downloads Unimo and installs the core
(Unimo Core), the API server (Link) and the web interface (Studio), and
sets up systemd services that start by themselves at every power on. It is
safe to run again (it resumes and cleans up after an interrupted run). With
1 GB of RAM it enables compressed swap (zram; it keeps the one the system
already has, as Pi OS Trixie does) and turns off services you
do not need. Full screen (kiosk) mode is set up only when a monitor is
connected and the system has a desktop. It takes 10 to 30 minutes. At the
end it prints the address, for example `http://192.168.1.50/`.

After the installation log out and in once (group `dialout` for the USB
board), or reboot: `sudo reboot`.

### 7. Open the address and use the wizard

![Open](img/install/07-open.svg)

Open the printed address in a browser on a computer or phone in the same
network. The first visit starts the wizard (12 steps): you create the
administrator account, choose machine type, board, axes, limit switches
and peripherals and get a ready `machine.cfg`. Nothing is written to the
board without your confirmation. The administrator password is **digits
only (8 to 12)**, because the login field has a numeric keypad. Forgotten
password or accounts from an older version:
`~/unified-machine-control/scripts/reset-access.sh` (removes accounts
only, a backup is kept, undo with `--restore`); the wizard starts again.

### 8. Connect the BTT board and write the firmware

Done in the wizard, in step 11 "Connect the board and write the
firmware" (you save the config in step 10).
Nothing is written by itself, you confirm every write.

1. Connect the board (e.g. Manta M8P v2) with a USB-C data cable (not
   charge only) to the Raspberry Pi. Keep the machine unpowered and
   nothing dangerous connected (spindle, plasma, heaters off).
2. In step 10 save the config, in step 11 press "Compile firmware". Compiling on a small Pi takes several minutes.
3. Put the board in DFU mode (BOOT jumper or button, see the board
   manual) and press "Find board". It shows up as device `0483:df11`
   (also visible with `lsusb`).
4. Press "Write to board" and confirm. Do not unplug USB or power while
   writing. Then remove the BOOT jumper, restart the board and use
   "Detect board address" to find it (`/dev/serial/by-id/…`).

Manta M8P v2: the USB-C does **not** reach the STM32. By the BTT schematic
it goes through the "UART to USB" switch to the CH340E bridge (CM4 console,
`1a86:7523` in `lsusb`) or (USB-OTG switch) to the CM4. The STM32 USB goes
only to the on-board USB hub whose upstream port leads only to the CM4/CB1
socket. Without a CM4, `0483:df11` and Klipper therefore never show up over
the USB-C. Options: fit the CM4/CB1 (the intended way), or UART (USART1,
PA10/PA9 on the TFT header, GPIO14/15 of an external Pi, firmware
`config/firmware-manta-m8p-v2-uart.config`, `serial: /dev/ttyAMA0` and
`baud: 250000` in `machine.cfg`), or CAN. Bootloader/firmware into the STM32
without a CM4: SD card (rename `klipper.bin` to `firmware.bin`, the board
needs the BTT bootloader) or SWD.

**Manta M8P v2 without a CM4 over UART (stm32flash).** Choose "UART" in
wizard step 11. Procedure:
1. Power off 24 V and the Pi. Connect Pi pin 8 (GPIO14, TX) to PA10, pin 10
   (GPIO15, RX) to PA9, pin 6 (GND) to GND of the TFT header. Do not connect
   +5V (3.3 V logic).
2. On the Pi run `scripts/enable-pi-uart.sh` (backs up `config.txt` and
   `cmdline.txt`, adds `enable_uart=1`, `dtoverlay=disable-bt`, turns off the
   serial console) and `sudo reboot`. Check: `ls -l /dev/serial0
   /dev/ttyAMA0`. Undo: `scripts/enable-pi-uart.sh --undo` and reboot.
   `--dry-run` only shows the changes.
3. Build the firmware (USART1, no bootloader, address 0x08000000).
4. Hold BOOT, press and release RESET, release BOOT and press "Check the
   link" (read only). Only then "Write to board" unlocks, and it asks for
   confirmation before writing.
Warning: writing at 0x08000000 erases the BTT bootloader, so SD updates stop
working. When moving to a CM4/CB1 later, write the bootloader
(`M8P_V2_H723_bootloader.bin`) over DFU, then the USB firmware with the
128 KiB offset. `stm32flash` 0.7 from Debian does not know the STM32H723
(id 0x483): the installer therefore builds a newer upstream (pinned commit)
with `scripts/install-stm32flash.sh` (`--user`, `--remove`). Writing over
UART is not yet verified on hardware (the link check is). The STM32H7 ROM
bootloader loses the first 32 bytes of the next 256 B block after a read (bug
confirmed by ST), so the wizard writes all blocks without `-v`, then reads the
whole image back, compares it and only then starts the program.

Way back: the board can always be put into DFU again to write another
firmware. You can compile ahead from the command line:
`scripts/install-unimo.sh --build-firmware` (compiles only, never writes).

### Install options

Add `bash -s -- <options>` after the pipe:

```
curl -fsSL <address>/get-unimo.sh | bash -s -- --static-ip 192.168.1.50/24 --gateway 192.168.1.1
```

Options (`scripts/install-unimo.sh --help`): `--cm4` (CM4 directly on the
Manta), `--static-ip`, `--backend fluidnc --fluidnc-host <ip>` (FluidNC
board), `--kiosk` / `--no-kiosk`, `--low-memory` / `--no-low-memory`,
`--dry-run` (only prints what it would do).

### Kiosk: Studio on the local monitor with touch

On Raspberry Pi OS Lite (no desktop) Studio can fill the screen of a
connected monitor (cage + chromium, lean for 1 GB of RAM). The installer
sets it up by itself when it finds a monitor or a USB touch screen. A
HDMI to VGA adapter without EDID reports no monitor, so force it:

```
cd ~/unified-machine-control && ./scripts/install-kiosk.sh --mode 1280x1024
sudo reboot
```

`--mode` writes a fixed resolution into `cmdline.txt`
(`video=HDMI-A-1:…D`, turns the connector on even without a monitor). If the monitor is in the second micro HDMI port (farther from USB-C), add `--hdmi HDMI-A-2`; the other port is switched off, otherwise cage stretches the page over two outputs and you only see half of it. If the touch is rotated, use
`--touch-rotate 90` (or 180, 270).
Pointer: never shown with a touch screen (some touch screens announce
themselves as a mouse too); without one it shows when you move a mouse.
`--no-hide-cursor` keeps it always. Log: `journalctl -u unimo-kiosk -b`.

**Switch the kiosk and the graphics off for good** (updates from Studio do
not bring them back):

```
cd ~/unified-machine-control
./scripts/install-kiosk.sh --remove
./scripts/install-plymouth.sh --remove
sudo systemctl set-default multi-user.target
sudo reboot
```

`systemctl disable` alone is not enough, an update restarts the kiosk. With
a manual `install-unimo.sh` add `--no-kiosk`. **Bring them back:**

```
cd ~/unified-machine-control
./scripts/install-kiosk.sh --mode 1280x1024 $(cat ~/.config/unimo/kiosk-args 2>/dev/null)
./scripts/install-plymouth.sh
sudo reboot
```

### Faster start of a small Pi

On a Pi 4 with 1 GB and a slow USB disk `./scripts/tune-pi.sh` helps: it
turns off the wait for the network at start (about 6 s), cloud-init after
the first start (about 8 s, only when the network settings are stored
permanently), upower, and sets the CPU governor to performance. Everything
is reverted by `./scripts/tune-pi.sh --undo`. The disk itself matters most
for responsiveness: a USB 2.0 stick is very slow at random writes, a USB 3
SSD or a good SD card (A1/A2) is clearly faster.

### Updating

Update Studio under Settings → Updates (the installer sets it up in
`moonraker.conf`; for an older install run the installer again). The
core and API server are updated with `scripts/get-unimo.sh`. You can run
the script again, it
is safe to repeat and never overwrites an existing `machine.cfg`.

### Troubleshooting

- **Cannot find the address:** look at the device list of the router; the
  name is `unimo`.
- **SSH refuses the password:** check user name and password in Imager
  (step 3).
- **The page does not open:** `systemctl status nginx moonraker
  unimo-core` and the logs in `~/printer_data/logs/`.
- **The core reports no connection to the MCU:** that is normal until a
  board is connected and set up; the wizard works anyway.

### Debian / PC

On Debian 12 or 13 (64-bit) run the same command in a terminal. You need
a user with `sudo`. A bootable PC image (ISO) is planned for later.
