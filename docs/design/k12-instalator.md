<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K12: Inštalátor a systém na CM4 (eMMC)

Stav: inštalátor `scripts/install-unimo.sh` napísaný, suchý beh
(`--dry-run`) na VM prešiel a **test na čistom Debiane 13 v kontajneri
prešiel** (2026-12-12, pozri časť 3). Zostáva test na CM4.

Cieľ: na čistý Raspberry Pi OS Lite 64-bit na CM4002032 (2 GB RAM,
32 GB eMMC, bez WiFi) jedným príkazom nainštalovať celé Unimo.

## 1. Nahratie Raspberry Pi OS do eMMC cez Mantu (rpiboot)

CM4 s eMMC nebootuje z microSD – systém sa nahrá cez USB-C Manty
nástrojom **rpiboot** (postup z manuálu BTT, kap. „CM4 eMMC Version“).
Robí sa raz, **mimo repozitára** (iba po súhlase LuKa).

1. **rpiboot** na počítači, ktorý bude nahrávať (VM `cnc` alebo
   Windows):
   - Linux: `sudo apt install git libusb-1.0-0-dev pkg-config build-essential`,
     potom `git clone --depth=1 https://github.com/raspberrypi/usbboot`,
     `cd usbboot && make` (návod: github.com/raspberrypi/usbboot),
   - Windows: inštalátor `rpiboot_setup.exe` z toho istého repozitára.
2. CM4 osadiť na Mantu (orientácia podľa manuálu), napájanie dosky
   **24 V** (USB z počítača nestačí), prepojka VUSB rozpojená.
3. Na Mante prepnúť **DIP prepínače 3 (RPIBOOT) a 4 (USBOTG) na ON**.
4. USB-C z Manty do počítača. Pri VM: prepojiť **port** v Proxmoxe
   (ako v `k12-firmver-a-usb.md`, kap. 2) – CM4 sa počas rpiboot
   preobjaví s iným ID (`0a5c:2711` Broadcom → úložisko).
5. `sudo ./rpiboot` – po chvíli sa eMMC objaví ako disk (`lsblk`,
   napr. `/dev/sdb`, 29 GB). Pri chybe odpojiť a pripojiť USB.
6. **Raspberry Pi Imager**: OS „Raspberry Pi OS Lite (64-bit)“ (aktuálne
   vydanie), úložisko = eMMC (pozor na správny disk). V nastaveniach:
   hostname (napr. `unimo-plasma`), používateľ a heslo, **SSH s kľúčom**,
   časové pásmo Europe/Bratislava, bez WiFi.
7. Po zápise vypnúť napájanie, **DIP 3 a 4 späť na OFF**, LAN kábel
   (tienený) do routra, zapnúť. CM4 dostane adresu z DHCP; nájsť ju
   v routri alebo `ping unimo-plasma.local`.

Návrat: eMMC sa dá kedykoľvek prepísať rovnakým postupom (rpiboot +
Imager). Záloha hotového systému: rpiboot a obraz disku
(`sudo dd if=/dev/sdX of=unimo-cm4.img bs=4M status=progress`).

## 2. Inštalácia Unimo

Na CM4 (SSH):

```
sudo apt update && sudo apt install -y git
git clone https://github.com/lukaskoprivnak-a11y/unified-machine-control.git
cd unified-machine-control
git checkout v0.1.0-rc1        # alebo vetva feature/cnc-mode
scripts/install-unimo.sh --cm4 --build-firmware
sudo reboot
```

Voľby (`scripts/install-unimo.sh --help`):

| Voľba | Význam |
|---|---|
| `--config <súbor>` | vzorový konfig pre nový `printer.cfg` (predvolene plazma na Mante); existujúci sa neprepíše |
| `--cm4` | zapne USB hostiteľa CM4 (`dtoverlay=dwc2,dr_mode=host` v `config.txt`, záloha `.bak-unimo`) – bez toho CM4 nevidí MCU dosky |
| `--static-ip 192.168.1.50/24 --gateway 192.168.1.1 [--dns …]` | pevná IP cez NetworkManager (odporúčaná je radšej rezervácia DHCP v routri) |
| `--build-firmware` | zostaví firmvér pre Mantu do `out-manta/` (**nenahrá ho**) |
| `--no-start` | nainštaluje, ale nespustí služby |
| `--dry-run` | iba vypíše, čo by urobil |

Čo inštalátor urobí (opakovane spustiteľný):

1. balíky: Python venv, kompilátory, ARM toolchain, `dfu-util`, nginx,
2. Python prostredie `~/klippy-env` pre jadro,
3. `~/printer_data` (config, logs, gcodes, comms), `printer.cfg` zo
   vzoru, `moonraker.conf`,
4. služba jadra `unimo-core` (názov z `branding/branding.json`),
5. API server (Moonraker z upstreamu) jeho vlastným inštalátorom,
6. Unimo Studio cez nginx na `http://<ip>/`,
7. voliteľne CM4 USB, pevná IP, zostavenie firmvéru.

**Nikdy** nenahráva firmvér a nepohne strojom. `update_manager`
nepridáva (rozhodnutie LuKa).

Po inštalácii: ID MCU z `ls /dev/serial/by-id/` do `[mcu] serial:`,
`sudo systemctl restart unimo-core`, Studio na `http://<ip>/`.

## 3. Test inštalátora

| Krok | Stav |
|---|---|
| syntax (`bash -n`), dĺžka riadkov | OK |
| suchý beh na VM `cnc` so všetkými voľbami | OK (2026-12-12) |
| čistý Debian 13 (x86) – celá inštalácia, Studio, API, služby po reštarte | OK (2026-12-12, kontajner) |
| Raspberry Pi OS Lite 64-bit na CM4 | keď bude CM4 |

Pri teste na čistom systéme sa overí: služby `unimo-core`, `moonraker`,
`nginx` bežia aj po reštarte, Studio sa načíta, API `/printer/info`
odpovedá (bez MCU hlási, že sa nevie pripojiť – očakávané), druhé
spustenie inštalátora nič nepokazí.

### Výsledok testu na čistom systéme (2026-12-12)

Prostredie: kontajner `systemd-nspawn` na VM `cnc` s čistým Debianom 13
(`debootstrap trixie`, iba `systemd`, `dbus`, `sudo`, `ca-certificates`,
`locales`), používateľ `pi` so `sudo`. Po teste bol kontajner zmazaný.

Postup: inštalácia s `--no-start` (štart služieb pri inštalácii bol v
kontajneri zablokovaný, aby nekolidovali s VM), potom reštart kontajnera
s vlastnou sieťou (`--private-network`) a kontrola služieb.

Nájdené a opravené chyby:

1. Na čistom systéme chýba `python3` a inštalátor ho potreboval na
   prečítanie názvu z `branding/branding.json` ešte pred inštaláciou
   balíkov (`python3: command not found`). Názov sa teraz číta cez
   `sed`.
2. S voľbou `--no-start` sa služba `moonraker` nezapla (`enable`) a po
   reštarte nebežala. Teraz sa zapína vždy, voľba `--no-start` iba
   vynechá okamžitý štart.

Výsledok po oprave:

| Kontrola | Výsledok |
|---|---|
| inštalácia na čistom systéme (`rc=0`) | OK |
| druhé spustenie inštalátora | OK, nič nepokazilo |
| po reštarte: `unimo-core`, `moonraker`, `nginx` aktívne, žiadna služba v stave failed | OK |
| `GET :7125/server/info` | OK, `klippy_connected: true`, žiadne chybné komponenty |
| `GET :7125/printer/info` | OK, stav `startup` (bez MCU – očakávané) |
| Studio cez nginx `GET /` a API cez nginx `/server/info` | 200 / 200 |

Poznámka: v kontajneri chýbal záznam názvu stroja v `/etc/hosts`
(`sudo: unable to resolve host`). Raspberry Pi OS ho má, preto to
inštalátor nerieši.
