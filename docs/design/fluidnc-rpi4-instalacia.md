<!--
Inštalácia Unimo Studio s FluidNC backendom na Raspberry Pi 4

Copyright (C) 2026  Lukáš Koprivňák

This file may be distributed under the terms of the GNU GPLv3 license.
-->

# Inštalácia na Raspberry Pi 4: Studio + most FluidNC + kiosk

Postup krok za krokom pre ovládací panel plazmového stola. Raspberry Pi 4
beží vedľa stola, na dotykovom monitore ukazuje Unimo Studio na celú
obrazovku a cez WiFi/LAN riadi dosku Doberman (ESP32, FluidNC). Návrh
mosta je v [fluidnc-backend.md](fluidnc-backend.md).

```
dotykový monitor (VGA + USB dotyk)
        │ micro HDMI → VGA, USB
Raspberry Pi 4 ── nginx (Studio) ── Unimo Link (Moonraker) ── most FluidNC
                                                                  │ WiFi:
                                                                  │ telnet 23
                                                                  │ HTTP 80
                                                         Doberman (FluidNC)
```

**Bezpečnosť:** E-STOP stola zostáva hardvérový na doske/stykačoch.
Tlačidlo E-STOP v Studiu je iba softvérový reset FluidNC. Program beží
z pamäte dosky (SD/LocalFS), takže výpadok WiFi ani reštart Raspberry Pi
rez nezastaví – zastaví ho len tlačidlo na stole alebo FluidNC.

Inštalátor do dosky **nič nenahráva ani nemení**. Most po spustení iba
číta: stav (`?`), verziu (`$I`), súradnice (`$#`, `$G`) a obsah
config.yaml. Programy nahráva až pri štarte programu a config.yaml mení
iba Správca v Studiu (so zálohou).

## 1. Čo treba

| Položka | Poznámka |
|---|---|
| Raspberry Pi 4, 2 GB RAM a viac | 1 GB stačí, Chromium je však pomalší |
| microSD 32 GB, trieda A1/A2 | alebo USB SSD |
| Napájací zdroj 5 V / 3 A USB-C | oficiálny; slabý zdroj = náhodné reštarty |
| Aktívny adaptér micro HDMI → VGA | VGA je analógová, pasívny kábel nefunguje. Niektoré adaptéry potrebujú napájanie cez USB |
| Monitor s VGA a dotykom cez USB | napr. 1280×1024 (5:4) alebo 1920×1080 |
| Sieť | Raspberry Pi a Doberman v tej istej sieti; Raspberry Pi najlepšie káblom |
| Klávesnica (len pri inštalácii) | neskôr stačí SSH |

## 2. Systém na kartu

1. Na PC spusti **Raspberry Pi Imager**.
2. Zariadenie: *Raspberry Pi 4*. Systém: **Raspberry Pi OS (64-bit)**
   s pracovným prostredím (nie *Lite*: kiosk potrebuje grafické
   prostredie labwc).
3. V nastaveniach (ozubené koliesko / *Edit settings*):
   - hostname, napr. `plazma-panel`,
   - používateľ a heslo (napr. `luko`),
   - WiFi (ak nepôjde kábel), krajina `SK`,
   - časové pásmo `Europe/Bratislava`, klávesnica `sk`,
   - zapni **SSH**.
4. Zapíš kartu, vlož ju do Raspberry Pi, pripoj monitor do portu
   **HDMI0** (bližšie k napájaciemu USB-C), sieť a napájanie.
5. Po prvom štarte sa prihlás cez SSH z PC:
   ```
   ssh luko@plazma-panel.local
   sudo apt update && sudo apt full-upgrade -y
   sudo reboot
   ```

## 3. Pevná adresa Dobermana

Most sa k doske pripája na pevnú IP adresu. V routeri nastav pre Doberman
**rezerváciu DHCP** (podľa MAC adresy ESP32), napr. `192.168.1.60`.
Overenie z Raspberry Pi:

```
ping -c 3 192.168.1.60
curl -s "http://192.168.1.60/command?plain=%5BESP800%5D"
```

Druhý príkaz iba číta informácie o doske (verzia WebUI/FluidNC).
Ak neodpovedá, otvor `http://192.168.1.60/` v prehliadači na PC.

## 4. Stiahnutie Unima

```
sudo apt install -y git
git clone -b feature/cnc-mode https://github.com/lukaskoprivnak-a11y/unified-machine-control.git \
    ~/unified-machine-control
cd ~/unified-machine-control
```

## 5. Inštalátor – najprv nanečisto

Najprv sa pozri, čo inštalátor urobí (nič nemení):

```
scripts/install-unimo.sh --backend fluidnc --fluidnc-host 192.168.1.60 \
    --kiosk --dry-run
```

Potom ostrá inštalácia, zatiaľ **bez spustenia mosta**:

```
scripts/install-unimo.sh --backend fluidnc --fluidnc-host 192.168.1.60 \
    --kiosk --no-start
```

Čo inštalátor urobí:

1. balíky: python3, python3-serial, nginx, curl, chromium,
2. priečinky `~/printer_data/{config,logs,gcodes,comms,database}`,
3. `~/printer_data/config/fluidnc.cfg` – nastavenie mosta (adresa dosky,
   typ stroja, úložisko programov, dotyk materiálu); existujúci súbor
   neprepíše,
4. služba `unimo-fluidnc.service` – most FluidNC, socket
   `~/printer_data/comms/klippy.sock` (namiesto Unimo jadra),
5. Unimo Link (Moonraker z upstreamu) + komponent rolí `studio_access`,
6. Studio cez nginx na `http://<raspberry>/`,
7. kiosk: automatické prihlásenie do pracovného prostredia, vypnuté
   zhasínanie obrazovky, `~/.local/bin/unimo-kiosk` v
   `~/.config/labwc/autostart`.

Unimo jadro (Klipper) sa pri `--backend fluidnc` neinštaluje.

### Nastavenie mosta

`nano ~/printer_data/config/fluidnc.cfg`:

| Kľúč | Význam |
|---|---|
| `host` | IP adresa Dobermana |
| `serial` | USB namiesto telnetu, napr. `/dev/ttyUSB0`. Pozor: otvorenie USB portu môže ESP32 reštartovať; súbory aj tak idú cez WiFi |
| `machine_type` | `plasma` |
| `program_storage` | `auto` (SD karta, ak je, inak pamäť LocalFS), `sd`, `localfs` |
| `touch_feed`, `touch_distance` | posuv a max. dráha sondovania G38.2 pri dotyku materiálu |
| `touch_offset` | dráha spínača plávajúcej hlavy (mm), Z0 = povrch plechu |
| `touch_retract` | odjazd po dotyku |

### Spustenie

Až keď súhlasíš s pripojením k doske:

```
sudo systemctl start unimo-fluidnc moonraker
sudo systemctl reload nginx
systemctl status unimo-fluidnc --no-pager
tail -f ~/printer_data/logs/fluidnc.log
```

V logu má byť `connected` a verzia FluidNC. Z PC otvor
`http://plazma-panel.local/` – v hlavičke Studia je „FluidNC v…“.
Ak FluidNC hlási, že treba referencovať, Studio ukáže žltý pruh
s tlačidlom **Referencovať**.

## 6. Monitor cez VGA

Raspberry Pi OS používa grafický ovládač KMS. Staré voľby
`hdmi_group`/`hdmi_mode` v `config.txt` pri ňom neplatia; rozlíšenie
sa nastavuje v **`/boot/firmware/cmdline.txt`**.

VGA adaptéry často neposielajú údaje o monitore (EDID). Ak je obraz
čierny alebo v zlom rozlíšení, dopíš na **koniec jediného riadku**
`cmdline.txt` (medzera pred, žiadny nový riadok):

```
video=HDMI-A-1:1280x1024@60D
```

`D` zapne výstup aj bez rozpoznaného monitora. Pre Full HD monitor
použi `1920x1080@60D`. Uloží sa to po `sudo reboot`. Aktuálne
rozlíšenie ukáže v termináli na Raspberry Pi príkaz `wlr-randr`.

Studio je odskúšané na 1280×1024 aj 1920×1080, ovládacie prvky majú
aspoň 44 px.

## 7. Dotyk cez USB

1. Pripoj USB kábel dotyku a zisti názov zariadenia:
   ```
   sudo apt install -y libinput-tools
   sudo libinput list-devices | grep -A2 -i touch
   ```
2. Priraď dotyk k monitoru – súbor `~/.config/labwc/rc.xml`, v sekcii
   `<labwc_config>`:
   ```xml
   <touch deviceName="NÁZOV ZARIADENIA" mapToOutput="HDMI-A-1"
          mouseEmulation="no" />
   ```
   Názov skopíruj presne z výpisu. Odhlás sa alebo reštartuj.
3. Ak dotyk reaguje zrkadlovo alebo otočene, nastav kalibračnú maticu
   pravidlom udev `/etc/udev/rules.d/99-touch.rules`:
   ```
   ACTION=="add|change", KERNEL=="event[0-9]*", ATTRS{name}=="NÁZOV ZARIADENIA", \
     ENV{LIBINPUT_CALIBRATION_MATRIX}="-1 0 1 0 1 0"
   ```
   | Problém | Matica |
   |---|---|
   | zrkadlovo vľavo/vpravo | `-1 0 1 0 1 0` |
   | zrkadlovo hore/dole | `1 0 0 0 -1 1` |
   | otočené o 180° | `-1 0 1 0 -1 1` |
   | vymenené osi X a Y | `0 1 0 1 0 0` |

   Potom `sudo udevadm control --reload && sudo udevadm trigger` alebo
   reštart.
4. Ak dotyk trafí trochu vedľa (starší odporový panel), matica má aj
   posun a mierku: `a 0 c 0 e f`, kde `a`, `e` sú mierky a `c`, `f`
   posuny (zlomky šírky/výšky obrazovky). Pošli mi, o koľko a ktorým
   smerom sa trafí vedľa, a maticu dopočítam.

## 8. Kiosk

Po reštarte sa Raspberry Pi prihlási samo a Chromium otvorí Studio na
celú obrazovku (skript počká, kým nginx odpovedá).

- Ukončenie kiosku: klávesnica `Alt+F4`, alebo cez SSH
  `pkill chromium`.
- Dočasné vypnutie: zakomentuj riadok `unimo-kiosk` v
  `~/.config/labwc/autostart`.
- Prihlásenie Správcu (úprava config.yaml, materiálov): v hlavičke
  Studia ťukni na rolu a zadaj PIN (Nastavenie → Prístup).
- Kurzor myši: labwc ho sám neskrýva; pri `mouseEmulation="no"` by sa
  dotykom nemal hýbať (over na svojom paneli).

## 9. Aktualizácia

```
cd ~/unified-machine-control
git pull
sudo systemctl restart unimo-fluidnc moonraker
```

Kiosk načíta novú verziu Studia po ďalšom obnovení stránky (alebo
`pkill chromium`, autostart ho nespustí znova – vtedy reštart).

## 10. Problémy

| Príznak | Príčina a riešenie |
|---|---|
| Studio hlási výpadok spojenia s doskou | Doberman mimo WiFi alebo iná IP. `ping`, rezervácia v routeri, `host` v `fluidnc.cfg`. Bežiaci program na doske pokračuje |
| Most sa nespája, v logu `refused` | Na doske je zapnutý iný telnet klient (len jedno spojenie) alebo je telnet vo FluidNC vypnutý |
| Program sa nenahrá | HTTP cesty `/upload` (SD) a `/files` (LocalFS) sa líšia podľa verzie WebUI. Pošli mi výpis `$I` a verziu WebUI |
| Čierny monitor | `video=` v `cmdline.txt`, port HDMI0, napájanie adaptéra |
| Dotyk mimo | názov zariadenia v `rc.xml`, matica v udev |
| Pomalé Chromium | Raspberry Pi 4 s 1 GB, karta pomalej triedy; pomôže USB SSD |

Logy: `~/printer_data/logs/fluidnc.log` (most),
`~/printer_data/logs/moonraker.log` (Unimo Link),
`journalctl -u unimo-fluidnc`.

## 11. Overenie bez dosky

Celý reťazec sa dá vyskúšať aj bez Dobermana s emulátorom FluidNC
(na Raspberry Pi alebo na PC):

```
python3 link/fluidnc/emulator.py --telnet 2323 --http 8088 &
# v fluidnc.cfg: host: 127.0.0.1, telnet_port: 2323, http_port: 8088
sudo systemctl restart unimo-fluidnc
```

Emulátor simuluje plazmový stôl 1500 × 3000 mm vrátane referencovania,
sondovania a behu programu z pamäte.
