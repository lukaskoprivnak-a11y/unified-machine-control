# -*- coding: utf-8 -*-
# Build the single-file design preview (index.html) from template.html,
# plasma.svg and palette-checks.json.
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import json, re
t = open('template.html', encoding='utf-8').read()
svg = re.sub(r'<!--.*?-->\s*', '',
             open('plasma.svg', encoding='utf-8').read(), count=1,
             flags=re.S)
t = t.replace('{{PLASMA}}', svg).replace(
    '{{CHECKS}}', open('palette-checks.json').read())
open('index.html', 'w', encoding='utf-8').write(t)
print(len(t), 'bytes')
