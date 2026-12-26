# Unimo – jeden `machine.cfg` (od verzie 0.8.5)

Unimo funguje ako Klipper: **všetko o stroji je v `machine.cfg` a nikde inde.**
Zmeníš hodnotu, reštartuješ jadro a platí všade (riadenie, Príprava, náhľad,
Prevádzka). Predtým boli rozmery na troch miestach (`machine.cfg`, profil stroja
v databáze Studia a `cnc_axis_a.json`, ktorý config prepisoval) a z toho vznikla
chyba „X je pod hranicou 2851“.

## Sekcie stroja

```
[table]                  # stôl na plech; bez nej Studio nemá rozloženie plechu
size_x: 2500             # plocha stola, mm
size_y: 1250
grate_z: -3              # Z roštu (Z 0 je vrch plechu)
plate_thickness: 3
safe_z: 5                # bezpečné Z mimo plechu
stop_height: 2           # výška dorazov nad plechom
stop_margin: 20          # voľný okraj pri dorazoch
# x_moves: torch|table   # čo hýbe osou X / Y (predvolene horák)
# y_moves: torch|table

[plate_stop 1]           # doraz na hrane Y0 alebo X0
edge: y0
position: 833            # mm pozdĺž hrany

[chuck]                  # otočná os A so skľučovadlom; bez tejto sekcie Studio
side: left               # o profiloch (rúry, jokle) nič neukazuje ani nehlási
axis_y: 650              # os tyče: Y a Z (Z 0 = vrch plechu)
axis_z: 127
jaw_end: -112            # X, kde končia čeľuste
max_radius: 85           # najväčší polomer tyče
work_min_x: 0            # pracovný priestor profilu v X (príprava, náhľad, riadenie)
work_max_x: 2540
collision_check: False   # True: portál drží keepout_gap od skľučovadla
```

Voliteľné kľúče `[chuck]`: `clearance`, `length`, `diameter`, `bore`, `radius`,
`keepout_gap`, `keepout_zgap`, `gantry`, `parts` (výšky častí portálu a
skľučovadla pre `collision_check`). Osi, rozsahy, rýchlosti, homing, sondu a sieť
určujú obvyklé sekcie Klippera. Sekcia `[cnc_axis a]` má už len `kind`, `role`,
`follower`, rýchlosti a podobne, **nie** rozmery stroja.

## Domov
Tlačidlo Domov pošle len `G28`. Poradie a pohyby určuje `[homing_override]`:

```
[homing_override]
axes: xyz
gcode:
  G28 Z
  G28 X Y
```

Kontrola kolízie so skľučovadlom je predvolene vypnutá a **homing neblokuje
nikdy**, ani keď je zapnutá. Za svoj config zodpovedá používateľ. Rozsahy osí
platia ako v Klipperi. E-STOP, STOP, POZASTAVIŤ a vypnutie horáka pri zastavení
ostávajú pevne v systéme.

## Zmeraná os tyče
Dotyk `CNC_AXIS_TOUCH MODE=axis` platí **hneď** (do reštartu). Uložíš ho
tlačidlom v Nastavenie → Stroj („Uložiť do machine.cfg“) alebo príkazom
`CNC_AXIS_SAVE AXIS=a`, ktorý zapíše `axis_y` a `axis_z` do `[chuck]` ako
`SAVE_CONFIG` (jadro sa reštartuje). **Počas úlohy sa neukladá.**
`CNC_AXIS_GEOMETRY` mení hodnotu len dočasne do reštartu.

## Čo ostáva mimo `machine.cfg`
Materiály, trysky, zákazky, ponuky, zvyšky, história, používatelia, nula plechu
(G54 a ďalšie), mapa plechu, bod prerušenia a 3D model. To nie je opis stroja.

## Chyby v configu
Jadro povie sekciu, kľúč, riadok a čo je zlé, po slovensky a anglicky, a pri
preklepe aj „Možno: …“:

```
Neznámy kľúč 'axis_yy' (preklep?) ([chuck] axis_yy, riadok 6) Možno: axis_y? ||
Option 'axis_yy' is not valid in this section ([chuck] axis_yy, line 6) Did you mean: axis_y?
```

## Prechod zo starších verzií
Pri prvom spustení nájde Studio staré rozmery (v `[cnc_axis a]`, v
`cnc_axis_a.json` a v profile stroja v databáze) a v **Nastavenie → Stroj**
ponúkne správcovi tabuľku rozdielov. Kde sa miesta líšia, vyberie zdroj (predvolene
to, čo jadro naozaj používalo). Po potvrdení sa urobí záloha
(`unimo_cfg_backups/machine.cfg.bak-…`), nové sekcie sa zapíšu do `machine.cfg`,
staré kľúče v `[cnc_axis a]` sa len zakomentujú (komentáre a ručné úpravy ostanú)
a jadro sa reštartuje. Staré súbory sa nemažú, len sa prestanú čítať. Kým sa to
nespraví, jadro beží, ale bez sekcie `[chuck]` Studio o profiloch nič neukazuje.

## Práva
Operátor nesmie meniť `machine.cfg`, spúšťať aktualizácie ani sprievodcu. Server
to kontroluje (nielen skrytie tlačidla); `CNC_AXIS_SAVE` a `CNC_AXIS_GEOMETRY` sú
len pre správcu.
