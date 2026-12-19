# -*- coding: utf-8 -*-
# Development proxy: serves Unimo Studio and forwards its API calls
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Lets a second simulated machine (scripts/sim-printer-stack.sh) use
# Studio without touching the nginx site of the main stack: Studio talks
# to /websocket and /server/... of its own origin, this proxy forwards
# them to the API server given on the command line.
# Usage: python studio_dev_proxy.py <studio dir> <branding dir> \
#            <api host:port> <listen port>
# Needs tornado (the API server's virtualenv has it). Development only.
import sys
import tornado.httpclient
import tornado.ioloop
import tornado.web
import tornado.websocket

STUDIO, BRAND, API, PORT = sys.argv[1], sys.argv[2], sys.argv[3], \
    int(sys.argv[4])

class WebSocketProxy(tornado.websocket.WebSocketHandler):
    def check_origin(self, origin):
        return True
    async def open(self):
        self.up = await tornado.websocket.websocket_connect(
            'ws://%s/websocket' % (API,), on_message_callback=self.from_up)
    def from_up(self, msg):
        if msg is None:
            self.close()
            return
        try:
            self.write_message(msg)
        except tornado.websocket.WebSocketClosedError:
            pass
    def on_message(self, msg):
        self.up.write_message(msg)
    def on_close(self):
        up = getattr(self, 'up', None)
        if up is not None:
            up.close()

class HttpProxy(tornado.web.RequestHandler):
    async def forward(self):
        client = tornado.httpclient.AsyncHTTPClient()
        body = self.request.body if self.request.method in ('POST', 'PUT') \
            else None
        headers = dict(self.request.headers)
        headers.pop('Host', None)
        resp = await client.fetch(
            'http://%s%s' % (API, self.request.uri),
            method=self.request.method, body=body, headers=headers,
            raise_error=False, allow_nonstandard_methods=True,
            request_timeout=600)
        self.set_status(resp.code)
        for name in ('Content-Type', 'Content-Disposition'):
            if name in resp.headers:
                self.set_header(name, resp.headers[name])
        if resp.body:
            self.write(resp.body)
    get = post = put = delete = forward

class NoCacheFiles(tornado.web.StaticFileHandler):
    def set_extra_headers(self, path):
        self.set_header('Cache-Control', 'no-store')

def main():
    app = tornado.web.Application([
        (r'/websocket', WebSocketProxy),
        (r'/(?:printer|api|access|machine|server)/.*', HttpProxy),
        (r'/studio/branding/(.*)', NoCacheFiles, {'path': BRAND}),
        (r'/studio/(.*)', NoCacheFiles,
         {'path': STUDIO, 'default_filename': 'index.html'}),
    ])
    app.listen(PORT)
    tornado.ioloop.IOLoop.current().start()

if __name__ == '__main__':
    main()
