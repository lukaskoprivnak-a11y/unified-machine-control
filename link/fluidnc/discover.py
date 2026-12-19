# -*- coding: utf-8 -*-
# Finding FluidNC boards in the local network and on USB (setup wizard)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# READ ONLY. The network scan opens TCP port 80 of the addresses of the
# local /24 networks; a host that answers gets HTTP GETs of
# /command?plain=[ESP800] (firmware info) and, if it is FluidNC, $I and
# $Config/Filename. Nothing else is sent, nothing is changed. USB serial
# ports are only listed from sysfs: opening the port of an ESP32 board
# resets it, so they are never opened here.
import asyncio, glob, ipaddress, os, re, subprocess, urllib.parse

HTTP_TIMEOUT = 2.5
CONNECT_TIMEOUT = 0.6
PARALLEL = 64

# USB serial chips of ESP32 boards (FluidNC) and native USB of the S3
USB_KNOWN = {
    ('10c4', 'ea60'): 'CP210x (ESP32)',
    ('1a86', '7523'): 'CH340 (ESP32)',
    ('1a86', '55d4'): 'CH9102 (ESP32)',
    ('303a', '1001'): 'ESP32-S3 USB',
    ('0403', '6001'): 'FTDI',
    ('1d50', '614e'): 'Unimo / Klipper MCU',
}


def parse_esp800(text):
    """'FW version: FluidNC v4.1.1 # FW target:grbl-embedded # ...
    # hostname:fluidnc # axis:3' -> dict or None if not FluidNC."""
    if 'FluidNC' not in text:
        return None
    out = {}
    m = re.search(r'FluidNC\s+(v?[\w.\-]+)', text)
    out['version'] = m.group(1) if m else ''
    for part in text.split('#'):
        k, sep, v = part.partition(':')
        if sep:
            out.setdefault(k.strip().lower().replace(' ', '_'), v.strip())
    return out


def parse_info(lines):
    """$I lines -> {'machine': ..., 'build': ...}"""
    out = {}
    for ln in lines:
        m = re.match(r'\[MSG:\s*Machine:\s*(.*?)\]\s*$', ln)
        if m:
            out['machine'] = m.group(1)
        m = re.match(r'\[VER:[^ ]*\s+FluidNC\s+(\S+)\s*(\(([^)]*)\))?', ln)
        if m:
            out['version'] = m.group(1)
            out['build'] = m.group(3) or ''
    return out


def local_networks():
    """IPv4 /24 networks of this host (larger ones are cut to the /24 of
    the own address: the scan stays small)."""
    nets = []
    try:
        txt = subprocess.run(['ip', '-o', '-4', 'addr', 'show', 'scope',
                              'global'], capture_output=True, text=True,
                             timeout=3).stdout
    except (OSError, subprocess.SubprocessError):
        txt = ''
    for m in re.finditer(r'inet (\d+\.\d+\.\d+\.\d+)/(\d+)', txt):
        addr = ipaddress.ip_address(m.group(1))
        if addr.is_loopback or addr.is_link_local:
            continue
        prefix = max(24, int(m.group(2)))
        net = ipaddress.ip_network('%s/%d' % (addr, prefix), strict=False)
        if net not in nets:
            nets.append(net)
    return nets


async def http_get(host, path, port=80, timeout=HTTP_TIMEOUT):
    reader, writer = await asyncio.wait_for(
        asyncio.open_connection(host, port), timeout)
    try:
        writer.write(('GET %s HTTP/1.0\r\nHost: %s\r\nConnection: close'
                      '\r\n\r\n' % (path, host)).encode())
        await writer.drain()
        data = b''
        end = asyncio.get_running_loop().time() + timeout
        while len(data) < 262144:
            left = end - asyncio.get_running_loop().time()
            if left <= 0:
                raise asyncio.TimeoutError()
            chunk = await asyncio.wait_for(reader.read(65536), left)
            if not chunk:
                break
            data += chunk
    finally:
        writer.close()
    head, _, body = data.partition(b'\r\n\r\n')
    if b' 200 ' not in head.split(b'\r\n', 1)[0]:
        raise IOError('HTTP %r' % (head[:40],))
    if b'chunked' in head.lower():
        body = dechunk(body)
    return body.decode(errors='replace')


def dechunk(body):
    out = b''
    while body:
        size, _, rest = body.partition(b'\r\n')
        try:
            n = int(size.split(b';')[0], 16)
        except ValueError:
            break
        if n == 0:
            break
        out += rest[:n]
        body = rest[n + 2:]
    return out


def command_path(cmd):
    return '/command?plain=' + urllib.parse.quote(cmd, safe='')


async def probe_host(host, port=80):
    """FluidNC info of one host, None if it is not a FluidNC board."""
    try:
        txt = await http_get(host, command_path('[ESP800]'), port)
    except (OSError, asyncio.TimeoutError):
        return None
    info = parse_esp800(txt)
    if info is None:
        return None
    board = {'host': host, 'port': port, 'version': info.get('version', ''),
             'hostname': info.get('hostname', ''),
             'axes': info.get('axis', ''), 'machine': '', 'config': ''}
    try:
        lines = (await http_get(host, command_path('$I'), port)).splitlines()
        i = parse_info(lines)
        board['machine'] = i.get('machine', '')
        board['version'] = i.get('version', board['version'])
        txt = await http_get(host, command_path('$Config/Filename'), port)
        m = re.search(r'\$Config/Filename=(\S+)', txt)
        board['config'] = m.group(1) if m else ''
    except (OSError, asyncio.TimeoutError):
        pass
    return board


async def port_open(host, port):
    try:
        _, w = await asyncio.wait_for(asyncio.open_connection(host, port),
                                      CONNECT_TIMEOUT)
    except (OSError, asyncio.TimeoutError):
        return False
    w.close()
    return True


async def scan_network(nets=None, port=80):
    nets = local_networks() if nets is None else nets
    sem = asyncio.Semaphore(PARALLEL)
    own = set()
    try:
        txt = subprocess.run(['hostname', '-I'], capture_output=True,
                             text=True, timeout=3).stdout
        own = set(txt.split())
    except (OSError, subprocess.SubprocessError):
        pass

    async def one(host):
        async with sem:
            if host in own or not await port_open(host, port):
                return None
            return await probe_host(host, port)
    hosts = [str(h) for n in nets for h in n.hosts()]
    found = await asyncio.gather(*(one(h) for h in hosts))
    return [b for b in found if b]


def _sysfs_usb(tty):
    """vid, pid, product, serial of /dev/ttyXXX from sysfs"""
    dev = os.path.realpath('/sys/class/tty/%s/device' % tty)
    for _ in range(4):
        if os.path.exists(os.path.join(dev, 'idVendor')):
            break
        dev = os.path.dirname(dev)
    else:
        return {}

    def rd(name):
        try:
            with open(os.path.join(dev, name)) as f:
                return f.read().strip()
        except OSError:
            return ''
    return {'vid': rd('idVendor'), 'pid': rd('idProduct'),
            'product': rd('product'), 'manufacturer': rd('manufacturer'),
            'serial': rd('serial'), 'usb_path': os.path.basename(dev)}


def scan_usb(by_id='/dev/serial/by-id'):
    out = []
    for path in sorted(glob.glob(os.path.join(by_id, '*'))):
        tty = os.path.basename(os.path.realpath(path))
        info = _sysfs_usb(tty)
        kind = USB_KNOWN.get((info.get('vid', ''), info.get('pid', '')), '')
        if 'Klipper' in path or 'katapult' in path:
            kind = 'Unimo / Klipper MCU'
        out.append({'path': path, 'tty': '/dev/' + tty, 'kind': kind,
                    'esp32': '(ESP32' in kind or 'ESP32-S3' in kind,
                    'vid': info.get('vid', ''), 'pid': info.get('pid', ''),
                    'product': info.get('product', ''),
                    'serial': info.get('serial', '')})
    return out


def valid_host(host):
    host = (host or '').strip()
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return bool(re.match(r'^[A-Za-z0-9][A-Za-z0-9.\-]{0,62}$', host))
