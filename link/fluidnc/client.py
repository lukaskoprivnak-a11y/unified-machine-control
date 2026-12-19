# -*- coding: utf-8 -*-
# FluidNC connection: telnet or USB serial line, plus HTTP for files
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# One line command at a time (send, wait for ok / error:N), realtime
# bytes at any time. Lines that are not answers (status reports, [MSG],
# ALARM, [PRB]) go to callbacks. Standard library only; the serial line
# needs pyserial.
import asyncio, json, logging, threading, urllib.parse, urllib.request, uuid

import grbl

class GrblError(Exception):
    def __init__(self, message, code=None):
        super().__init__(message)
        self.code = code


class TelnetLink:
    """Raw TCP to the FluidNC telnet port (no telnet negotiation)."""

    def __init__(self, host, port):
        self.host, self.port = host, port
        self.reader = self.writer = None

    async def open(self):
        self.reader, self.writer = await asyncio.wait_for(
            asyncio.open_connection(self.host, self.port), 5.)

    async def readline(self):
        data = await self.reader.readline()
        if not data:
            raise ConnectionError('closed by the board')
        return data.decode(errors='replace')

    def write(self, data):
        self.writer.write(data)

    def close(self):
        if self.writer is not None:
            try:
                self.writer.close()
            except Exception:
                pass
        self.writer = None

    def describe(self):
        return 'telnet %s:%d' % (self.host, self.port)


class SerialLink:
    """USB serial line (pyserial in a reader thread). Opening the port
    can reset an ESP32 board through DTR/RTS: both are held low."""

    def __init__(self, device, baud=115200):
        self.device, self.baud = device, baud
        self.port = None
        self.queue = None

    async def open(self):
        import serial
        loop = asyncio.get_running_loop()
        self.queue = asyncio.Queue()
        port = serial.Serial()
        port.port = self.device
        port.baudrate = self.baud
        port.timeout = 0.2
        port.dtr = False
        port.rts = False
        await loop.run_in_executor(None, port.open)
        self.port = port

        def reader():
            buf = b''
            while self.port is port:
                try:
                    data = port.read(256)
                except Exception:
                    loop.call_soon_threadsafe(self.queue.put_nowait, None)
                    return
                buf += data
                while b'\n' in buf:
                    line, buf = buf.split(b'\n', 1)
                    loop.call_soon_threadsafe(self.queue.put_nowait, line)
        threading.Thread(target=reader, daemon=True).start()

    async def readline(self):
        line = await self.queue.get()
        if line is None:
            raise ConnectionError('serial line closed')
        return line.decode(errors='replace') + '\n'

    def write(self, data):
        self.port.write(data)

    def close(self):
        port, self.port = self.port, None
        if port is not None:
            try:
                port.close()
            except Exception:
                pass

    def describe(self):
        return 'serial %s' % (self.device,)


class FluidClient:
    """Keeps the connection, polls the status, runs line commands."""

    def __init__(self, link, on_status, on_line, on_state,
                 poll=0.2, retry=2.0, stale=6.0):
        self.link = link
        self.on_status = on_status      # parsed status dict
        self.on_line = on_line          # every other line from the board
        self.on_state = on_state        # (connected: bool, message)
        self.poll = poll
        self.retry = retry
        # The board answers every status poll: silence this long with no
        # command in progress = a dead link (WiFi gone without a TCP
        # reset), which is closed and opened again
        self.stale = stale
        self.connected = False
        self.pending = None             # [future, lines] of the command
        self.cmd_lock = asyncio.Lock()
        self.version = ''
        self.stopping = False
        self.tasks = []

    def start(self):
        self.tasks.append(asyncio.ensure_future(self.run()))

    async def stop(self):
        self.stopping = True
        for t in self.tasks:
            t.cancel()
        self.link.close()

    async def run(self):
        while not self.stopping:
            try:
                await self.link.open()
            except Exception as e:
                self.on_state(False, 'FluidNC not reachable (%s): %s' % (
                    self.link.describe(), e))
                await asyncio.sleep(self.retry)
                continue
            self.connected = True
            poller = asyncio.ensure_future(self.poll_loop())
            try:
                self.on_state(True, '')
                while True:
                    try:
                        raw = await asyncio.wait_for(self.link.readline(),
                                                     self.stale)
                    except asyncio.TimeoutError:
                        if self.pending is not None:
                            continue    # a long command: it has a timeout
                        raise ConnectionError('no answer from the board '
                                              'for %.0f s' % (self.stale,))
                    # Keep the indentation (config.yaml is read this way)
                    line = raw.rstrip('\r\n')
                    if line.strip():
                        self.handle(line)
            except (ConnectionError, OSError, asyncio.IncompleteReadError,
                    ValueError) as e:
                logging.info("fluidnc: connection lost: %s", e)
            finally:
                poller.cancel()
                self.connected = False
                self.link.close()
                self.fail_pending('connection to FluidNC lost')
                self.on_state(False, 'Connection to FluidNC lost (%s)' % (
                    self.link.describe(),))
            await asyncio.sleep(self.retry)

    async def poll_loop(self):
        while True:
            try:
                self.link.write(grbl.RT_STATUS)
            except Exception:
                return
            await asyncio.sleep(self.poll)

    def handle(self, line):
        st = grbl.parse_status(line)
        if st is not None:
            self.on_status(st)
            return
        if grbl.is_greeting(line.strip()):
            self.version = grbl.parse_version(line) or self.version
            # A reset ends any command in progress
            self.fail_pending('FluidNC was reset')
        reply = grbl.parse_reply(line)
        if reply is not None and reply[0] in ('ok', 'error') \
                and self.pending is not None:
            fut, lines = self.pending
            self.pending = None
            if not fut.done():
                if reply[0] == 'ok':
                    fut.set_result(lines)
                else:
                    fut.set_exception(GrblError(grbl.error_text(reply[1]),
                                                reply[1]))
            if reply[0] == 'error':
                self.on_line(line)
            return
        if self.pending is not None:
            self.pending[1].append(line)
        self.on_line(line)

    def fail_pending(self, why):
        if self.pending is not None:
            fut = self.pending[0]
            self.pending = None
            if not fut.done():
                fut.set_exception(GrblError(why))

    def realtime(self, data):
        if not self.connected:
            raise GrblError('FluidNC not connected')
        self.link.write(data)

    async def command(self, line, timeout=30.):
        """Sends one line, returns the lines before its ok."""
        async with self.cmd_lock:
            if not self.connected:
                raise GrblError('FluidNC not connected')
            fut = asyncio.get_running_loop().create_future()
            self.pending = [fut, []]
            self.link.write(line.encode() + b'\n')
            try:
                return await asyncio.wait_for(fut, timeout)
            except asyncio.TimeoutError:
                self.pending = None
                raise GrblError('no answer from FluidNC to %r' % (line,))


class HttpFiles:
    """File access over the FluidNC web server. The routes follow the
    WebUI of FluidNC (SD card: /upload, flash: /files); check them on the
    board's version, they are kept here only."""

    ROUTES = {'sd': '/upload', 'localfs': '/files'}

    def __init__(self, host, port=80, timeout=60.):
        self.base = 'http://%s:%d' % (host, port)
        self.timeout = timeout

    def _get(self, path, args):
        url = self.base + path + '?' + urllib.parse.urlencode(args)
        with urllib.request.urlopen(url, timeout=self.timeout) as r:
            return r.read()

    def list_sync(self, fs):
        data = json.loads(self._get(self.ROUTES[fs], {'path': '/'}))
        # FluidNC 4.1 answers {"status": "No SD card"} without a list
        if 'files' not in data:
            raise IOError('%s: %s' % (fs, data.get('status', 'no list')))
        # Sizes are strings, directories have size -1
        return {f['name']: int(f.get('size', 0) or 0)
                for f in data['files'] if int(f.get('size', 0) or 0) >= 0}

    def download_sync(self, fs, name):
        """The file as stored (blank lines and CRLF kept, unlike
        $LocalFS/Show over telnet)"""
        url = self.base + '/' + fs + '/' + urllib.parse.quote(name)
        with urllib.request.urlopen(url, timeout=self.timeout) as r:
            return r.read()

    def delete_sync(self, fs, name):
        self._get(self.ROUTES[fs], {'path': '/', 'action': 'delete',
                                    'filename': name})

    def upload_sync(self, fs, name, data):
        bnd = uuid.uuid4().hex
        body = (('--%s\r\nContent-Disposition: form-data; name="path"\r\n\r\n'
                 '/\r\n--%s\r\nContent-Disposition: form-data; '
                 'name="myfile[]"; filename="/%s"\r\nContent-Type: '
                 'application/octet-stream\r\n\r\n') % (bnd, bnd, name)
                ).encode() + data + ('\r\n--%s--\r\n' % bnd).encode()
        req = urllib.request.Request(
            self.base + self.ROUTES[fs], data=body, method='POST',
            headers={'Content-Type': 'multipart/form-data; boundary=' + bnd})
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            r.read()

    async def call(self, fn, *args):
        return await asyncio.get_running_loop().run_in_executor(
            None, fn, *args)

    async def list(self, fs):
        return await self.call(self.list_sync, fs)

    async def delete(self, fs, name):
        return await self.call(self.delete_sync, fs, name)

    async def download(self, fs, name):
        return await self.call(self.download_sync, fs, name)

    async def upload(self, fs, name, data):
        return await self.call(self.upload_sync, fs, name, data)
