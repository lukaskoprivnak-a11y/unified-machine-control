# -*- coding: utf-8 -*-
# Generate the schematic illustrations of docs/INSTALL.md (own drawings)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# They are simplified diagrams, not screenshots of any program: the real
# windows of Raspberry Pi Imager look a little different between versions.
import os

HERE = os.path.dirname(os.path.abspath(__file__))
HEAD = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320" '
        'role="img" aria-label="%s" font-family="Arial, sans-serif">'
        '<rect width="640" height="320" rx="16" fill="#151517"/>'
        '<rect x="0" y="0" width="640" height="8" rx="4" fill="#D32F2F"/>')
TAIL = '</svg>'


def t(x, y, s, size=16, fill='#F4F4F5', weight='400', anchor='start'):
    return ('<text x="%s" y="%s" font-size="%s" fill="%s" font-weight="%s" '
            'text-anchor="%s">%s</text>' % (x, y, size, fill, weight,
                                            anchor, s))


def box(x, y, w, h, fill='#202024', stroke='#8A8A94', r=10, sw=2):
    return ('<rect x="%s" y="%s" width="%s" height="%s" rx="%s" fill="%s" '
            'stroke="%s" stroke-width="%s"/>' % (x, y, w, h, r, fill,
                                                  stroke, sw))


def badge(n):
    return ('<circle cx="40" cy="44" r="20" fill="#D32F2F"/>'
            + t(40, 51, n, 20, '#FFFFFF', '700', 'middle'))


def field(x, y, w, label, value):
    return (t(x, y - 6, label, 12, '#A9A9B2')
            + box(x, y, w, 34, '#0F0F11', '#8A8A94', 8, 1.5)
            + t(x + 10, y + 22, value, 15))


IMAGES = {}

IMAGES['01-download'] = (
    'Download Raspberry Pi Imager',
    badge(1) + t(76, 52, 'Download Raspberry Pi Imager', 22, weight='700')
    + box(60, 90, 520, 150)
    + t(90, 130, 'raspberrypi.com/software', 18, '#FF7468')
    + t(90, 165, 'Windows  ·  macOS  ·  Ubuntu / Debian', 16, '#A9A9B2')
    + box(90, 185, 220, 40, '#D32F2F', '#FFD400', 10, 3)
    + t(200, 211, 'Download', 17, '#FFFFFF', '700', 'middle')
    + t(60, 280, 'Install it and start it. You need a microSD card '
        '(16 GB or more).', 14, '#A9A9B2'))

IMAGES['02-choose-os'] = (
    'Choose device, system and card',
    badge(2) + t(76, 52, 'Choose device, system and card', 22, weight='700')
    + field(60, 100, 520, 'Raspberry Pi device', 'Raspberry Pi 4')
    + field(60, 160, 520, 'Operating system',
            'Raspberry Pi OS (other) > Raspberry Pi OS Lite (64-bit)')
    + field(60, 220, 520, 'Storage', 'your microSD card (check the size!)')
    + t(60, 290, 'Lite, 64-bit, Bookworm. Do NOT pick the desktop '
        'version.', 14, '#FBBF24'))

IMAGES['03-settings'] = (
    'Customise the system before writing',
    badge(3) + t(76, 52, 'Customise before writing', 22, weight='700')
    + t(76, 74, '(button "Edit settings", or the customisation steps in '
        'newer versions)', 12, '#A9A9B2')
    + field(40, 110, 270, 'Hostname', 'unimo')
    + field(330, 110, 270, 'User name / password', 'pi / your password')
    + field(40, 170, 270, 'Wi-Fi name (SSID)', 'your network')
    + field(330, 170, 270, 'Wi-Fi password / country', '******** / SK')
    + box(40, 225, 560, 50, '#202024', '#4ADE80', 10, 2)
    + t(60, 257, '[x]  Enable SSH  (use password authentication)', 17,
        '#4ADE80', '700')
    + t(40, 302, 'Also set the time zone and keyboard. Remember the user '
        'name and password.', 13, '#A9A9B2'))

IMAGES['04-write'] = (
    'Write the card',
    badge(4) + t(76, 52, 'Write the card', 22, weight='700')
    + box(60, 100, 200, 120)
    + t(160, 150, 'Imager', 20, '#F4F4F5', '700', 'middle')
    + t(160, 178, 'Next > Yes > Yes', 14, '#A9A9B2', anchor='middle')
    + '<path d="M270 160 H350" stroke="#D32F2F" stroke-width="6" '
      'marker-end="url(#a)"/>'
    + '<defs><marker id="a" markerWidth="8" markerHeight="8" refX="4" '
      'refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="#D32F2F"/>'
      '</marker></defs>'
    + box(370, 120, 150, 90, '#2C2C32', '#8A8A94', 8, 2)
    + box(390, 100, 40, 24, '#8A8A94', '#8A8A94', 4, 1)
    + t(445, 172, 'microSD', 16, '#F4F4F5', '700', 'middle')
    + t(60, 270, 'The card is erased. Wait for "Write successful", then '
        'remove the card.', 14, '#FBBF24'))

IMAGES['05-first-boot'] = (
    'First start of the Raspberry Pi',
    badge(5) + t(76, 52, 'First start', 22, weight='700')
    + box(60, 100, 170, 110, '#2C2C32', '#8A8A94', 10, 2)
    + t(145, 150, 'Raspberry Pi 4', 16, '#F4F4F5', '700', 'middle')
    + t(145, 175, '1. microSD inside', 13, '#A9A9B2', anchor='middle')
    + t(145, 195, '2. network cable (or Wi-Fi)', 13, '#A9A9B2',
        anchor='middle')
    + box(300, 120, 120, 60, '#202024', '#8A8A94', 8, 2)
    + t(360, 156, 'Router', 16, '#F4F4F5', '700', 'middle')
    + '<path d="M230 150 H300" stroke="#8A8A94" stroke-width="4"/>'
    + box(470, 125, 110, 50, '#D32F2F', '#FFD400', 8, 3)
    + t(525, 156, 'Power 5 V', 16, '#FFFFFF', '700', 'middle')
    + '<path d="M525 175 V238 H145 V212" fill="none" '
      'stroke="#D32F2F" stroke-width="3" '
      'stroke-dasharray="6 5"/>'
    + t(60, 280, 'Power on and wait 2 to 3 minutes: the first start sets '
        'the system up and reboots once.', 14, '#FBBF24'))

IMAGES['06-install'] = (
    'Run the install command',
    badge(6) + t(76, 52, 'Run the install command', 22, weight='700')
    + box(40, 90, 560, 150, '#0F0F11', '#8A8A94', 10, 2)
    + t(60, 120, '$ ssh pi@unimo.local', 16, '#4ADE80')
    + t(60, 150, '$ curl -fsSL .../get-unimo.sh | bash', 16, '#4ADE80')
    + t(60, 190, '### Unimo is installed', 16, '#F4F4F5')
    + t(60, 215, 'Open:  http://192.168.1.50/', 16, '#FF7468', '700')
    + t(40, 280, 'The exact command is in the text below. It takes 10 to '
        '30 minutes.', 14, '#A9A9B2'))

IMAGES['07-open'] = (
    'Open the address in a browser',
    badge(7) + t(76, 52, 'Open the address and set up', 22, weight='700')
    + box(60, 90, 520, 170, '#202024', '#8A8A94', 12, 2)
    + box(80, 106, 480, 30, '#0F0F11', '#8A8A94', 15, 1.5)
    + t(100, 127, 'http://192.168.1.50/', 15, '#F4F4F5')
    + box(90, 156, 130, 90, '#151517', '#D32F2F', 8, 3)
    + t(155, 190, 'Step 1/11', 14, '#F4F4F5', '700', 'middle')
    + t(155, 212, 'Welcome', 13, '#A9A9B2', anchor='middle')
    + t(250, 185, 'Create the administrator account,', 14, '#F4F4F5')
    + t(250, 207, 'then follow the wizard.', 14, '#F4F4F5')
    + t(250, 235, 'No board needed to start.', 13, '#A9A9B2'))

for name, (title, body) in IMAGES.items():
    with open(os.path.join(HERE, name + '.svg'), 'w') as f:
        f.write((HEAD % title) + body + TAIL + '\n')
print(len(IMAGES), 'images')
