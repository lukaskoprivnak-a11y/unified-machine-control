# -*- coding: utf-8 -*-
# CNC mode: messages for the interface in Slovak and English
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.

def bi(sk, en):
    # "sk || en": the Studio shows the language of the user, the console
    # adds the English original
    return "%s || %s" % (sk, en)

def parts(msg):
    # (sk, en) of a message, twice the same for a plain English one
    msg = str(msg).strip()
    sk, sep, en = msg.partition(' || ')
    return (sk, en) if sep else (msg, msg)

def wrap(sk, en, msg):
    # Puts another message (either kind) into a longer one with one %s
    a, b = parts(msg)
    return bi(sk % (a,), en % (b,))
