# Úvodná obrazovka pri štarte (Plymouth)

Na Raspberry Pi s kioskom sa namiesto textu štartu zobrazí logo Unimo a tenký
ukazovateľ priebehu; kiosk ho potom prekryje Studiom.

- Téma: `branding/plymouth/` (modul `script`, tmavé pozadie, logo, pruh
  priebehu). Názov témy sa berie z `branding/branding.json` ako pri kiosku.
- Inštalácia: `scripts/install-plymouth.sh` (raz, s heslom, rovnako ako
  `install-kiosk.sh`). Spustí sa samo pri **novej** inštalácii s kioskom;
  `--no-plymouth` ju vypne, `--plymouth` ju nainštaluje aj bez kiosku.
  Aktualizácia z rozhrania boot súbory **nikdy** nemení.
- Skript: nainštaluje `plymouth`, skopíruje tému do
  `/usr/share/plymouth/themes/<názov>/`, nastaví ju (`plymouth-set-default-theme -R`,
  predošlá téma sa uloží pre `--remove`) a do `cmdline.txt` pridá
  `quiet splash plymouth.ignore-serial-consoles logo.nologo
  vt.global_cursor_default=0` (pôvodný súbor zostane ako
  `cmdline.txt.bak-<názov>`, slová kiosku `video=` a `drm.edid_firmware=` sa
  nedotknú).
- `scripts/install-plymouth.sh --remove` vráti predošlú tému a vyberie len tieto slová.
- Test: `test/update/plymouth_test.sh` (v CI cez `test_update_nosudo.py`),
  sandbox s falošným koreňovým priečinkom.
- Overenie na skutočnom Pi (zatiaľ nie je urobené, VM nemá obrazovku
  Pi): po reštarte uvidíš logo; ak sa objaví text, pozri
  `journalctl -b -u plymouth-start`.

Alternatívy: vlastný `fbi`/`splashscreen` služba (zamietnuté: Plymouth je
štandard Raspberry Pi OS a skrýva aj text jadra), animovaná téma
(zbytočne ťažká na 1 GB RAM).
