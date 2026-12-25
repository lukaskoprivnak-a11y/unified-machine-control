# -*- coding: utf-8 -*-
# Work log ("História"): every run of a program, in SQLite on the host
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# A component for the API server (Moonraker, GNU GPLv3), installed as a
# symbolic link into moonraker/components by
# scripts/install-link-components.sh and enabled with a [studio_history]
# section in moonraker.conf.
#
# Every run of a program is recorded by the server itself (not by the
# browser): start and end, net cutting time against stops, operator (the
# logged in user), job number (optional, asked at the start), program and
# parts, material and thickness, pieces, cut length, pierces, result
# (completed / aborted / E-STOP with the time and the program line) and a
# note. The data is in one SQLite file, <data>/unimo_history/history.sqlite3.
# A snapshot for the backups is made with the sqlite backup API
# (/server/studio_history/backup), so it is consistent while a job runs.
#
# Consumables (electrode, nozzle): the counters are sums over the runs
# since the last "replaced" entry, with a limit and a warning.
#
# Price calculation: the rates of the shop and the quotes (one per job
# number) are kept here as well, so the snapshot covers them and a quote
# can be compared with the runs of its job. Endpoints cost_*: admin only,
# reading included.
#
# Price offers: company data, customers and offers with versions and states
# (cost_company, cost_customers, cost_offers). Numbers come from the
# server and are never given twice (cost_numbers).
#
# Deleting records and changing the limits are admin only (the roles of
# studio_access); recording, notes and "replaced" are open to operators.
#
# The module has no import of the API server at the top: the logic (database,
# program analysis, run tracking, CSV) is plain Python and is unit tested
# without a server (test/studio/test_history.py).
#
# [studio_history]
# db_path: ...               # default <data path>/unimo_history/history.sqlite3
from __future__ import annotations
import bisect
import csv
import io
import json
import logging
import math
import os
import re
import sqlite3
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

OWN_PREFIX = '/server/studio_history/'
CONSUMABLES = ('electrode', 'nozzle')
# The E-STOP button of the interface and M112 stop the core with these texts
SOFT_ESTOP = re.compile(r'webhooks request|M112')
ESTOP = re.compile(r'e-?stop|emergency|webhooks request|M112', re.I)

RESULTS = ('running', 'completed', 'aborted', 'estop', 'error',
           'interrupted')
ARC_PHASES = ('piercing', 'cutting', 'held')
CHECKPOINT = 15.            # seconds between saves of a running record
PENDING_TTL = 180.          # seconds a "prepare" waits for the start
MAX_QUOTE = 128 * 1024      # bytes of one stored quote
MAX_RATES = 512 * 1024      # with the logo of the company
MAX_COMPANY = 2048 * 1024   # with the logo and the signatures
MAX_CUSTOMER = 16 * 1024
MAX_OFFER = 2048 * 1024     # a sent offer keeps its logo and signature
# An offer is a draft until it is sent; after that its content is fixed
OFFER_SENT = ('sent', 'accepted', 'rejected')
DEFAULT_SETTINGS: Dict[str, Any] = {
    'ask_job': True,
    'shift_hours': 8.0,
    # limits of consumables, 0 = no limit
    'electrode_pierces': 0, 'electrode_arc_min': 0,
    'nozzle_pierces': 0, 'nozzle_arc_min': 0,
}
SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    start_ts REAL NOT NULL,
    end_ts REAL,
    duration_s REAL DEFAULT 0,
    cut_s REAL DEFAULT 0,
    arc_s REAL DEFAULT 0,
    paused_s REAL DEFAULT 0,
    operator TEXT DEFAULT '',
    job_no TEXT DEFAULT '',
    filename TEXT DEFAULT '',
    parts TEXT DEFAULT '',
    pieces INTEGER DEFAULT 0,
    material TEXT DEFAULT '',
    thickness REAL DEFAULT 0,
    cut_len_mm REAL DEFAULT 0,
    pierces INTEGER DEFAULT 0,
    result TEXT DEFAULT 'running',
    detail TEXT DEFAULT '',
    end_line INTEGER,
    total_lines INTEGER,
    note TEXT DEFAULT '',
    machine_type TEXT DEFAULT '',
    source TEXT DEFAULT 'auto',
    arc_lost INTEGER DEFAULT 0,
    ignite_fails INTEGER DEFAULT 0,
    events TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS runs_start ON runs(start_ts);
CREATE INDEX IF NOT EXISTS runs_job ON runs(job_no);
CREATE TABLE IF NOT EXISTS consumable_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    kind TEXT NOT NULL,
    operator TEXT DEFAULT '',
    note TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
);
CREATE TABLE IF NOT EXISTS cost_rates (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cost_quotes (
    job_no TEXT PRIMARY KEY,
    ts REAL NOT NULL,
    user TEXT DEFAULT '',
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cost_company (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cost_customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cost_offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL,
    version INTEGER NOT NULL,
    state TEXT NOT NULL,
    ts REAL NOT NULL,
    user TEXT DEFAULT '',
    job_no TEXT DEFAULT '',
    data TEXT NOT NULL,
    UNIQUE (number, version)
);
CREATE TABLE IF NOT EXISTS cost_numbers (
    number TEXT PRIMARY KEY,
    year INTEGER NOT NULL,
    n INTEGER NOT NULL
);
"""
RUN_FIELDS = ('end_ts', 'duration_s', 'cut_s', 'arc_s', 'paused_s',
              'operator', 'job_no', 'filename', 'parts', 'pieces',
              'material', 'thickness', 'cut_len_mm', 'pierces', 'result',
              'detail', 'end_line', 'total_lines', 'note', 'machine_type',
              'start_ts', 'source', 'arc_lost', 'ignite_fails', 'events')


# ------------------------------------------------------------ program
class ProgramInfo:
    """Static analysis of a G-code program: pieces, parts, line numbers,
    and the torch-on cut length and number of pierces up to a byte
    position (the position the core reports while a job runs)."""

    PIECE_RE = re.compile(r'^; piece: (.+)$')
    PART_RE = re.compile(r'\(\s*\d+:\s*(.+?)\s+(outline|hole\s+\d+)\s*\)',
                         re.I)

    def __init__(self, text: str) -> None:
        self.offsets: List[int] = []     # byte offset of every line start
        self.cum_len: List[float] = []   # cut length before the line
        self.cum_pierce: List[int] = []  # pierces before the line
        self.parts: Dict[str, int] = {}
        self.pieces = 0
        self.cum_pieces: List[int] = []  # pieces separated before the line
        self.profile = False             # a profile program (0.8.0)
        self._parse(text)
        self.total_lines = len(self.offsets)

    def _parse(self, text: str) -> None:
        off = 0
        x = y = 0.
        absolute = True
        scale = 1.
        torch = False
        length = 0.
        pierces = 0
        mode = 1
        for raw in text.splitlines(keepends=True):
            self.offsets.append(off)
            self.cum_len.append(length)
            self.cum_pierce.append(pierces)
            self.cum_pieces.append(self.pieces if self.profile else 0)
            off += len(raw.encode('utf-8', 'replace'))
            if raw.startswith('; UNIMO-PROFILE'):
                self.profile = True
            pm = self.PIECE_RE.match(raw)
            if pm:
                self.pieces += 1
                self.parts[pm.group(1).strip()] = self.parts.get(
                    pm.group(1).strip(), 0) + 1
                continue
            if self.profile and raw.startswith('CNC_PATH '):
                sm = re.search(r'\bS=(-?\d+\.?\d*)', raw)
                if sm and torch:
                    length += float(sm.group(1))
                continue
            m = self.PART_RE.search(raw)
            if m:
                if m.group(2).lower() == 'outline':
                    self.pieces += 1
                    self.parts[m.group(1)] = self.parts.get(m.group(1), 0) + 1
            line = re.sub(r'\([^)]*\)', ' ', raw.split(';', 1)[0]).upper()
            words = dict()
            for w, v in re.findall(r'([A-Z])\s*(-?\d*\.?\d+)', line):
                words.setdefault(w, []).append(float(v))
            gs = words.get('G', [])
            ms = words.get('M', [])
            if 20 in gs:
                scale = 25.4
            if 21 in gs:
                scale = 1.
            if 90 in gs:
                absolute = True
            if 91 in gs:
                absolute = False
            for g in gs:
                if g in (0, 1, 2, 3):
                    mode = int(g)
            for mm in ms:
                if mm in (3, 4):
                    if not torch:
                        pierces += 1
                    torch = True
                elif mm in (5, 2, 30):
                    torch = False
            if 'X' in words or 'Y' in words:
                nx = x
                ny = y
                if 'X' in words:
                    v = words['X'][-1] * scale
                    nx = v if absolute else x + v
                if 'Y' in words:
                    v = words['Y'][-1] * scale
                    ny = v if absolute else y + v
                if torch and mode in (1, 2, 3):
                    length += self._seg(mode, x, y, nx, ny, words, scale)
                x, y = nx, ny

    @staticmethod
    def _seg(mode: int, x: float, y: float, nx: float, ny: float,
             words: Dict[str, List[float]], scale: float) -> float:
        chord = math.hypot(nx - x, ny - y)
        if mode == 1 or 'I' not in words and 'J' not in words:
            return chord
        i = words.get('I', [0.])[-1] * scale
        j = words.get('J', [0.])[-1] * scale
        r = math.hypot(i, j)
        if r < 1e-9:
            return chord
        cx, cy = x + i, y + j
        a0 = math.atan2(y - cy, x - cx)
        a1 = math.atan2(ny - cy, nx - cx)
        sweep = a1 - a0
        if mode == 2:                       # clockwise
            while sweep >= 0:
                sweep -= 2 * math.pi
        else:
            while sweep <= 0:
                sweep += 2 * math.pi
        if chord < 1e-9:                    # full circle
            return 2 * math.pi * r
        return abs(sweep) * r

    def line_at(self, pos: Optional[int]) -> Optional[int]:
        """1-based number of the line that starts at or contains the byte
        position (the line being executed)."""
        if pos is None or not self.offsets:
            return None
        i = bisect.bisect_right(self.offsets, max(0, int(pos))) - 1
        return max(1, i + 1)

    def stats_at(self, pos: Optional[int], done: bool) -> Tuple[int, float]:
        if done or pos is None or not self.offsets:
            if not self.offsets:
                return 0, 0.
            if done:
                return self.cum_pierce[-1], self.cum_len[-1]
        i = bisect.bisect_right(self.offsets, max(0, int(pos or 0))) - 1
        i = max(0, min(i, len(self.offsets) - 1))
        return self.cum_pierce[i], self.cum_len[i]

    def pieces_at(self, pos: Optional[int], done: bool) -> int:
        """Pieces separated up to the position (profile programs: the
        pieces really burned, also in a stopped run)."""
        if done or pos is None or not self.offsets:
            return self.pieces
        i = bisect.bisect_right(self.offsets, max(0, int(pos))) - 1
        return self.cum_pieces[max(0, min(i, len(self.cum_pieces) - 1))]

    def parts_text(self) -> str:
        return ', '.join('%s x%d' % (k, v) if v > 1 else k
                         for k, v in self.parts.items())


# ----------------------------------------------------------- database
class HistoryDB:
    def __init__(self, path: str) -> None:
        self.path = path
        if path != ':memory:':
            os.makedirs(os.path.dirname(path), exist_ok=True)
        self.conn = sqlite3.connect(path, check_same_thread=False,
                                    timeout=10)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA)
        self._migrate()
        self.conn.commit()

    def _migrate(self) -> None:
        # Columns added after the first release (older files and snapshots)
        have = {r[1] for r in self.conn.execute('PRAGMA table_info(runs)')}
        for col, ddl in (('arc_lost', 'INTEGER DEFAULT 0'),
                         ('ignite_fails', 'INTEGER DEFAULT 0'),
                         ('events', "TEXT DEFAULT ''")):
            if col not in have:
                self.conn.execute('ALTER TABLE runs ADD COLUMN %s %s'
                                  % (col, ddl))

    # settings
    def settings(self) -> Dict[str, Any]:
        out = dict(DEFAULT_SETTINGS)
        for r in self.conn.execute('SELECT key, value FROM settings'):
            if r['key'] in out:
                try:
                    out[r['key']] = json.loads(r['value'])
                except ValueError:
                    pass
        return out

    def set_settings(self, values: Dict[str, Any]) -> Dict[str, Any]:
        for k, v in values.items():
            if k not in DEFAULT_SETTINGS:
                raise ValueError('unknown setting %s' % (k,))
            d = DEFAULT_SETTINGS[k]
            if isinstance(d, bool):
                v = bool(v)
            else:
                v = float(v)
                if v < 0 or v > 1e7 or v != v:
                    raise ValueError('bad value for %s' % (k,))
                if k != 'shift_hours':
                    v = int(v)
            self.conn.execute(
                'INSERT INTO settings(key, value) VALUES(?, ?) '
                'ON CONFLICT(key) DO UPDATE SET value=excluded.value',
                (k, json.dumps(v)))
        self.conn.commit()
        return self.settings()

    # runs
    def insert_run(self, **f: Any) -> int:
        cols = [k for k in f if k in RUN_FIELDS]
        cur = self.conn.execute(
            'INSERT INTO runs(%s) VALUES(%s)' % (
                ','.join(cols), ','.join('?' * len(cols))),
            [f[k] for k in cols])
        self.conn.commit()
        return int(cur.lastrowid)

    def update_run(self, rid: int, **f: Any) -> None:
        cols = [k for k in f if k in RUN_FIELDS]
        if not cols:
            return
        self.conn.execute(
            'UPDATE runs SET %s WHERE id=?' % (
                ','.join(c + '=?' for c in cols)),
            [f[k] for k in cols] + [rid])
        self.conn.commit()

    def get_run(self, rid: int) -> Optional[Dict[str, Any]]:
        r = self.conn.execute('SELECT * FROM runs WHERE id=?',
                              (rid,)).fetchone()
        return dict(r) if r else None

    @staticmethod
    def _where(flt: Dict[str, Any]) -> Tuple[str, List[Any]]:
        w: List[str] = []
        a: List[Any] = []
        if flt.get('from') is not None:
            w.append('start_ts >= ?')
            a.append(float(flt['from']))
        if flt.get('to') is not None:
            w.append('start_ts < ?')
            a.append(float(flt['to']))
        if flt.get('job'):
            w.append('job_no = ?')
            a.append(str(flt['job']))
        if flt.get('operator'):
            w.append('operator = ?')
            a.append(str(flt['operator']))
        if flt.get('result'):
            w.append('result = ?')
            a.append(str(flt['result']))
        q = str(flt.get('q') or '').strip()
        if q:
            like = '%' + q.replace('\\', '\\\\').replace('%', '\\%') \
                .replace('_', '\\_') + '%'
            w.append("(job_no LIKE ? ESCAPE '\\' OR filename LIKE ? "
                     "ESCAPE '\\' OR operator LIKE ? ESCAPE '\\' OR parts "
                     "LIKE ? ESCAPE '\\' OR material LIKE ? ESCAPE '\\' "
                     "OR note LIKE ? ESCAPE '\\')")
            a.extend([like] * 6)
        return (' WHERE ' + ' AND '.join(w)) if w else '', a

    def list_runs(self, flt: Dict[str, Any], limit: int = 200,
                  offset: int = 0) -> Tuple[List[Dict[str, Any]], int]:
        where, args = self._where(flt)
        total = self.conn.execute('SELECT COUNT(*) FROM runs' + where,
                                  args).fetchone()[0]
        rows = self.conn.execute(
            'SELECT * FROM runs' + where + ' ORDER BY start_ts DESC, id '
            'DESC LIMIT ? OFFSET ?', args + [int(limit), int(offset)])
        return [dict(r) for r in rows], int(total)

    def delete_runs(self, ids: List[int]) -> int:
        n = 0
        for i in ids:
            n += self.conn.execute('DELETE FROM runs WHERE id=? AND '
                                   "result != 'running'", (int(i),)).rowcount
        self.conn.commit()
        return n

    def recent_jobs(self, limit: int = 8) -> List[str]:
        rows = self.conn.execute(
            "SELECT job_no, MAX(start_ts) m FROM runs WHERE job_no != '' "
            'GROUP BY job_no ORDER BY m DESC LIMIT ?', (limit,))
        return [r['job_no'] for r in rows]

    def mark_interrupted(self) -> int:
        n = self.conn.execute(
            "UPDATE runs SET result='interrupted', "
            "detail='the server stopped during the run', "
            'end_ts=COALESCE(end_ts, start_ts + duration_s) '
            "WHERE result='running'").rowcount
        self.conn.commit()
        return n

    # summaries
    def summary_jobs(self, flt: Dict[str, Any]) -> List[Dict[str, Any]]:
        where, args = self._where(flt)
        rows = self.conn.execute(
            "SELECT job_no, COUNT(*) runs, SUM(duration_s) duration_s, "
            "SUM(cut_s) cut_s, SUM(pieces) pieces, SUM(cut_len_mm) "
            "cut_len_mm, SUM(pierces) pierces, MIN(start_ts) first_ts, "
            "MAX(start_ts) last_ts FROM runs" + where
            + " GROUP BY job_no ORDER BY last_ts DESC", args)
        out = [dict(r) for r in rows]
        for o in out:
            w2, a2 = self._where(flt)
            extra = ('job_no = ?')
            mats = self.conn.execute(
                "SELECT material, thickness, COUNT(*) runs, "
                "SUM(cut_len_mm) cut_len_mm, SUM(pieces) pieces FROM runs"
                + (w2 + ' AND ' if w2 else ' WHERE ') + extra
                + " GROUP BY material, thickness ORDER BY runs DESC",
                a2 + [o['job_no']])
            o['materials'] = [dict(m) for m in mats]
        return out

    def summary_period(self, flt: Dict[str, Any], by: str
                       ) -> List[Dict[str, Any]]:
        fmt = {'day': '%Y-%m-%d', 'week': '%Y-W%W', 'month': '%Y-%m'}.get(
            by, '%Y-%m-%d')
        where, args = self._where(flt)
        rows = self.conn.execute(
            "SELECT strftime('%s', start_ts, 'unixepoch', 'localtime') "
            "period, COUNT(*) runs, SUM(duration_s) duration_s, "
            "SUM(cut_s) cut_s, SUM(arc_s) arc_s, SUM(paused_s) paused_s, "
            "SUM(pieces) pieces, SUM(cut_len_mm) cut_len_mm, "
            "SUM(pierces) pierces FROM runs" % (fmt,) + where
            + " GROUP BY period ORDER BY period", args)
        return [dict(r) for r in rows]

    # consumables
    def last_replaced(self, kind: str) -> Optional[Dict[str, Any]]:
        r = self.conn.execute(
            'SELECT * FROM consumable_events WHERE kind=? ORDER BY ts DESC, '
            'id DESC LIMIT 1', (kind,)).fetchone()
        return dict(r) if r else None

    def consumable_status(self, kind: str, now: float) -> Dict[str, Any]:
        last = self.last_replaced(kind)
        since = last['ts'] if last else 0.
        r = self.conn.execute(
            'SELECT COALESCE(SUM(pierces), 0) p, COALESCE(SUM(arc_s), 0) a, '
            'COUNT(*) n FROM runs WHERE start_ts >= ?', (since,)).fetchone()
        s = self.settings()
        lp = int(s.get(kind + '_pierces', 0))
        la = int(s.get(kind + '_arc_min', 0))
        frac = 0.
        if lp:
            frac = max(frac, r['p'] / lp)
        if la:
            frac = max(frac, r['a'] / 60. / la)
        warn = 'over' if (lp or la) and frac >= 1 else (
            'near' if (lp or la) and frac >= 0.8 else 'ok')
        return {'kind': kind, 'since': last['ts'] if last else None,
                'replaced_by': last['operator'] if last else '',
                'note': last['note'] if last else '',
                'pierces': int(r['p']), 'arc_s': float(r['a']),
                'runs': int(r['n']), 'limit_pierces': lp,
                'limit_arc_min': la, 'fraction': frac, 'warn': warn}

    def replace(self, kinds: List[str], operator: str, note: str,
                ts: float) -> None:
        for k in kinds:
            if k not in CONSUMABLES:
                raise ValueError('unknown consumable %s' % (k,))
            self.conn.execute(
                'INSERT INTO consumable_events(ts, kind, operator, note) '
                'VALUES(?,?,?,?)', (ts, k, operator, note))
        self.conn.commit()

    def consumable_events(self, limit: int = 30) -> List[Dict[str, Any]]:
        return [dict(r) for r in self.conn.execute(
            'SELECT * FROM consumable_events ORDER BY ts DESC, id DESC '
            'LIMIT ?', (limit,))]

    # price calculation
    @staticmethod
    def _pack(value: Any, limit: int) -> str:
        if not isinstance(value, dict):
            raise ValueError('an object is expected')
        # NaN and Infinity are not JSON: the browser could not read it back
        data = json.dumps(value, ensure_ascii=False, allow_nan=False)
        if len(data.encode()) > limit:
            raise ValueError('too much data')
        return data

    def rates(self) -> Optional[Dict[str, Any]]:
        r = self.conn.execute('SELECT data FROM cost_rates').fetchone()
        return json.loads(r['data']) if r else None

    def set_rates(self, rates: Dict[str, Any]) -> None:
        self.conn.execute(
            'INSERT INTO cost_rates(id, data) VALUES(1, ?) '
            'ON CONFLICT(id) DO UPDATE SET data=excluded.data',
            (self._pack(rates, MAX_RATES),))
        self.conn.commit()

    def save_quote(self, quote: Dict[str, Any], user: str, ts: float,
                   overwrite: bool = False) -> bool:
        """False: the job number has a quote and overwrite is not set."""
        data = self._pack(quote, MAX_QUOTE)
        job = str(quote.get('job_no') or '').strip()
        if not job or len(job) > 60:
            raise ValueError('a job number is needed')
        if not isinstance(quote.get('calc'), dict):
            raise ValueError('the calculation is missing')
        cur = self.conn.execute(
            'INSERT INTO cost_quotes(job_no, ts, user, data) '
            'VALUES(?,?,?,?) ON CONFLICT(job_no) DO '
            + ('UPDATE SET ts=excluded.ts, user=excluded.user, '
               'data=excluded.data' if overwrite else 'NOTHING'),
            (job, ts, user, data))
        self.conn.commit()
        return cur.rowcount > 0

    def quotes(self, limit: int = 200) -> List[Dict[str, Any]]:
        """Newest first, each with the sums of the finished runs of its
        job ("actual"); demo data is not counted."""
        out = []
        for r in self.conn.execute(
                'SELECT * FROM cost_quotes ORDER BY ts DESC LIMIT ?',
                (max(1, min(1000, limit)),)).fetchall():
            q = json.loads(r['data'])
            q.update(job_no=r['job_no'], ts=r['ts'], user=r['user'],
                     actual=self._actual(r['job_no']))
            out.append(q)
        return out

    def _actual(self, job_no: str) -> Dict[str, Any]:
        return dict(self.conn.execute(
            'SELECT COUNT(*) runs, '
            + ', '.join('COALESCE(SUM(%s), 0) %s' % (c, c) for c in (
                'duration_s', 'cut_s', 'arc_s', 'paused_s',
                'cut_len_mm', 'pierces'))
            # a run that was stopped has the pieces of its program
            + ", COALESCE(SUM(CASE WHEN result='completed' THEN pieces "
            "ELSE 0 END), 0) pieces FROM runs WHERE job_no=? AND "
            "source != 'seed' AND result != 'running'",
            (job_no,)).fetchone())

    def delete_quote(self, job_no: str) -> bool:
        cur = self.conn.execute('DELETE FROM cost_quotes WHERE job_no=?',
                                (job_no,))
        self.conn.commit()
        return cur.rowcount > 0

    # price offers
    def company(self) -> Optional[Dict[str, Any]]:
        r = self.conn.execute('SELECT data FROM cost_company').fetchone()
        return json.loads(r['data']) if r else None

    def set_company(self, company: Dict[str, Any]) -> None:
        self.conn.execute(
            'INSERT INTO cost_company(id, data) VALUES(1, ?) '
            'ON CONFLICT(id) DO UPDATE SET data=excluded.data',
            (self._pack(company, MAX_COMPANY),))
        self.conn.commit()

    def customers(self) -> List[Dict[str, Any]]:
        out = [dict(json.loads(r['data']), id=r['id'])
               for r in self.conn.execute('SELECT * FROM cost_customers')]
        return sorted(out, key=lambda c: str(c.get('name', '')).lower())

    def save_customer(self, customer: Dict[str, Any]) -> int:
        """Returns the id; a new customer gets one."""
        data = self._pack(customer, MAX_CUSTOMER)
        if not str(customer.get('name') or '').strip():
            raise ValueError('Zadaj názov zákazníka || Enter the name of '
                             'the customer')
        cid = customer.get('id')
        if cid is None:
            cid = self.conn.execute(
                'INSERT INTO cost_customers(data) VALUES(?)',
                (data,)).lastrowid
        elif not self.conn.execute(
                'UPDATE cost_customers SET data=? WHERE id=?',
                (data, int(cid))).rowcount:
            raise ValueError('no such customer')
        self.conn.commit()
        return int(cid)

    def delete_customer(self, cid: int) -> bool:
        cur = self.conn.execute('DELETE FROM cost_customers WHERE id=?',
                                (cid,))
        self.conn.commit()
        return cur.rowcount > 0

    def next_number(self, ts: float) -> Tuple[str, int, int]:
        """(number, year, n) the next offer gets. The year is the one of
        the clock. Every number that was given stays in cost_numbers, also
        when its offer is deleted, so it is never given again."""
        c = self.company() or {}
        prefix = re.sub(r'[^A-Za-z0-9]', '', str(c.get('prefix', 'CP')))[:10]
        year = time.localtime(ts).tm_year
        n = self.conn.execute('SELECT COALESCE(MAX(n), 0) FROM cost_numbers '
                              'WHERE year=?', (year,)).fetchone()[0] + 1
        # numbers given before this system are skipped by the admin
        if c.get('next_year') == year:
            n = max(n, int(c.get('next_n') or 1))
        while True:
            number = '-'.join(x for x in (prefix, str(year), '%03d' % n) if x)
            if not self.conn.execute('SELECT 1 FROM cost_numbers WHERE '
                                     'number=?', (number,)).fetchone():
                return number, year, n
            n += 1

    def _offer_row(self, oid: Any) -> Any:
        r = self.conn.execute('SELECT * FROM cost_offers WHERE id=?',
                              (int(oid),)).fetchone()
        if r is None:
            raise ValueError('no such offer')
        return r

    def save_offer(self, offer: Dict[str, Any], user: str, ts: float,
                   send: bool = False) -> int:
        """Stores a draft, a new one (no id) gets its number. send: the
        draft is final and cannot be changed any more."""
        offer = dict(offer) if isinstance(offer, dict) else offer
        oid = offer.pop('id', None) if isinstance(offer, dict) else None
        data = self._pack(offer, MAX_OFFER)
        if not isinstance(offer.get('items'), list):
            raise ValueError('the items are missing')
        if send and not isinstance(offer.get('frozen'), dict):
            raise ValueError('the company data of a sent offer are missing')
        job = str(offer.get('job_no') or '').strip()[:60]
        state = 'sent' if send else 'draft'
        with self.conn:
            if oid is None:
                number, year, n = self.next_number(ts)
                self.conn.execute('INSERT INTO cost_numbers(number, year, n) '
                                  'VALUES(?,?,?)', (number, year, n))
                oid = self.conn.execute(
                    'INSERT INTO cost_offers(number, version, state, ts, '
                    'user, job_no, data) VALUES(?,1,?,?,?,?,?)',
                    (number, state, ts, user, job or number, data)).lastrowid
            else:
                r = self._offer_row(oid)
                number = r['number']
                if r['state'] != 'draft':
                    raise ValueError('Odoslaná ponuka sa nedá zmeniť, vytvor '
                                     'novú verziu || A sent offer cannot be '
                                     'changed, make a new version')
                self.conn.execute(
                    'UPDATE cost_offers SET state=?, ts=?, user=?, job_no=?, '
                    'data=? WHERE id=?',
                    (state, ts, user, job or number, data, oid))
            if send:
                self.conn.execute(
                    "UPDATE cost_offers SET state='replaced' WHERE number=? "
                    'AND id != ?', (number, oid))
        return int(oid)

    def set_offer_state(self, oid: int, state: str) -> None:
        r = self._offer_row(oid)
        if state not in OFFER_SENT or r['state'] not in OFFER_SENT:
            raise ValueError('this state cannot be set')
        self.conn.execute('UPDATE cost_offers SET state=? WHERE id=?',
                          (state, r['id']))
        self.conn.commit()

    def new_offer_version(self, oid: int, user: str, ts: float) -> int:
        """A draft with the content of a sent offer, the same number and
        the next version; an open draft of that number is returned."""
        r = self._offer_row(oid)
        d = self.conn.execute(
            "SELECT id FROM cost_offers WHERE number=? AND state='draft'",
            (r['number'],)).fetchone()
        if d:
            return int(d['id'])
        data = json.loads(r['data'])
        data.pop('frozen', None)
        v = self.conn.execute('SELECT MAX(version) FROM cost_offers WHERE '
                              'number=?', (r['number'],)).fetchone()[0] + 1
        new = self.conn.execute(
            'INSERT INTO cost_offers(number, version, state, ts, user, '
            "job_no, data) VALUES(?,?,'draft',?,?,?,?)",
            (r['number'], v, ts, user, r['job_no'],
             self._pack(data, MAX_OFFER))).lastrowid
        self.conn.commit()
        return int(new)

    def _offer(self, r: Any) -> Dict[str, Any]:
        o = json.loads(r['data'])
        o.update({k: r[k] for k in ('id', 'number', 'version', 'state', 'ts',
                                    'user', 'job_no')})
        return o

    def offer(self, oid: int) -> Dict[str, Any]:
        return self._offer(self._offer_row(oid))

    def offers(self, limit: int = 500) -> List[Dict[str, Any]]:
        """Newest number first, without the pictures of the sent ones."""
        out = []
        for r in self.conn.execute(
                'SELECT * FROM cost_offers ORDER BY (SELECT MIN(id) FROM '
                'cost_offers f WHERE f.number=cost_offers.number) DESC, '
                'version DESC LIMIT ?',
                (max(1, min(2000, limit)),)).fetchall():
            o = self._offer(r)
            if isinstance(o.get('frozen'), dict):
                o['frozen'] = {k: v for k, v in o['frozen'].items()
                               if k not in ('logo', 'sign')}
            o['actual'] = self._actual(r['job_no'])
            out.append(o)
        return out

    def delete_offer(self, oid: int) -> bool:
        """Only a draft; its number is not given again."""
        cur = self.conn.execute(
            "DELETE FROM cost_offers WHERE id=? AND state='draft'", (oid,))
        self.conn.commit()
        return cur.rowcount > 0

    def restore_from(self, src: str) -> int:
        """Replace the content with a snapshot made by backup_to(). The
        file is checked first; returns the number of runs restored."""
        c = sqlite3.connect(src)
        try:
            tables = {r[0] for r in c.execute(
                "SELECT name FROM sqlite_master WHERE type='table'")}
            if not {'runs', 'consumable_events', 'settings'} <= tables:
                raise ValueError('not a history snapshot')
            n = c.execute('SELECT COUNT(*) FROM runs').fetchone()[0]
            # numbers given after the snapshot must not be given again
            given = [tuple(r) for r in self.conn.execute(
                'SELECT number, year, n FROM cost_numbers')]
            c.backup(self.conn)
        finally:
            c.close()
        self.conn.executescript(SCHEMA)
        self._migrate()
        self.conn.executemany('INSERT OR IGNORE INTO cost_numbers(number, '
                              'year, n) VALUES(?,?,?)', given)
        self.conn.commit()
        return int(n)

    def backup_to(self, dest: str) -> None:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        out = sqlite3.connect(dest)
        try:
            self.conn.backup(out)
        finally:
            out.close()


# ------------------------------------------------------------ tracking
class RunTracker:
    """Turns the status of the core (print_stats, virtual_sdcard, the
    torch and the safety object) into run records. Pure logic: the
    component feeds it and tells it about a shutdown."""

    def __init__(self, db: HistoryDB, clock: Callable[[], float] = time.time,
                 machine_type: str = '') -> None:
        self.db = db
        self.clock = clock
        self.machine_type = machine_type
        self.status: Dict[str, Dict[str, Any]] = {}
        self.cur: Optional[Dict[str, Any]] = None
        self.rid: Optional[int] = None
        self.last_t = 0.
        self.info: Optional[ProgramInfo] = None
        self.pending: Optional[Dict[str, Any]] = None
        self.materials: Callable[[], List[Dict[str, Any]]] = lambda: []
        self.load_program: Callable[[str], Optional[ProgramInfo]] = \
            lambda name: None
        self.tool_base = 0
        self.base_lost = self.base_fail = 0
        self.events: List[Dict[str, Any]] = []

    # ----------------------------------------------------- helpers
    def running(self) -> bool:
        return self.cur is not None

    def prepare(self, meta: Dict[str, Any]) -> None:
        meta = dict(meta)
        meta['ts'] = self.clock()
        self.pending = meta

    def _tool(self) -> Dict[str, Any]:
        for k, v in self.status.items():
            if k.startswith('cnc_tool '):
                return v
        return {}

    def _has_tool(self) -> bool:
        return any(k.startswith('cnc_tool ') for k in self.status)

    def _account(self, now: float) -> None:
        if self.cur is None or not self.last_t:
            self.last_t = now
            return
        dt = max(0., now - self.last_t)
        self.last_t = now
        state = self.status.get('print_stats', {}).get('state')
        if state == 'paused':
            self.cur['paused_s'] += dt
        phase = self._tool().get('phase')
        if phase in ARC_PHASES:
            self.cur['arc_s'] += dt
        if phase == 'cutting':
            self.cur['cut_s'] += dt

    def _snapshot(self, now: float, done: bool) -> Dict[str, Any]:
        c = self.cur or {}
        pos = self.status.get('virtual_sdcard', {}).get('file_position')
        f: Dict[str, Any] = {
            'duration_s': max(0., now - c['start_ts']),
            'cut_s': c['cut_s'], 'arc_s': c['arc_s'],
            'paused_s': c['paused_s'], 'end_ts': now}
        if self.info is not None:
            p, ln = self.info.stats_at(pos, done)
            f['cut_len_mm'] = ln
            f['pierces'] = p
            if self.info.profile:
                f['pieces'] = self.info.pieces_at(pos, done)
            f['end_line'] = self.info.line_at(pos) if not done \
                else self.info.total_lines
            f['total_lines'] = self.info.total_lines
        f['arc_lost'] = len([e for e in self.events if e['type'] == 'arc_lost'])
        f['ignite_fails'] = len([e for e in self.events
                                 if e['type'] == 'ignite_fail'])
        f['events'] = json.dumps(self.events, ensure_ascii=False)
        if self._has_tool():
            n = max(0, int(self._tool().get('pierce_count', 0) or 0)
                    - self.tool_base)
            if n or 'pierces' not in f:
                f['pierces'] = n
        return f

    def _start(self, now: float) -> None:
        ps = self.status.get('print_stats', {})
        meta = self.pending if self.pending and \
            now - self.pending['ts'] <= PENDING_TTL else {}
        self.pending = None
        tool = self._tool()
        material = str(tool.get('material') or meta.get('material') or '')
        thickness = float(meta.get('thickness') or 0.)
        for m in self.materials():
            if m.get('name') == material and m.get('thickness'):
                thickness = float(m['thickness'])
                break
        fn = str(ps.get('filename') or '')
        self.info = self.load_program(fn) if fn else None
        self.tool_base = int(tool.get('pierce_count', 0) or 0)
        self.base_lost = int(tool.get('arc_lost_count', 0) or 0)
        self.base_fail = int(tool.get('ignite_fail_count', 0) or 0)
        self.events = []
        self.cur = {'start_ts': now, 'cut_s': 0., 'arc_s': 0.,
                    'paused_s': 0.}
        self.last_t = now
        rec: Dict[str, Any] = dict(
            start_ts=now, operator=str(meta.get('operator') or ''),
            job_no=str(meta.get('job_no') or '')[:60], filename=fn,
            material=material, thickness=thickness, result='running',
            machine_type=self.machine_type,
            parts=self.info.parts_text() if self.info else '',
            pieces=self.info.pieces if self.info else 0,
            total_lines=self.info.total_lines if self.info else None)
        self.rid = self.db.insert_run(**rec)

    def set_info(self, info: Optional[ProgramInfo]) -> None:
        """The program was analysed after the start (slow file)."""
        self.info = info
        if info is not None and self.rid is not None:
            self.db.update_run(self.rid, parts=info.parts_text(),
                               pieces=info.pieces,
                               total_lines=info.total_lines)

    def _finish(self, now: float, result: str, detail: str) -> None:
        if self.cur is None or self.rid is None:
            return
        self._account(now)
        f = self._snapshot(now, result == 'completed')
        f['result'] = result
        f['detail'] = detail[:300]
        self.db.update_run(self.rid, **f)
        self.cur = None
        self.rid = None
        self.info = None

    # ----------------------------------------------------- inputs
    def feed(self, diff: Dict[str, Any], now: Optional[float] = None) -> None:
        now = self.clock() if now is None else now
        self._account(now)
        for k, v in diff.items():
            if isinstance(v, dict):
                self.status.setdefault(k, {}).update(v)
        ps = self.status.get('print_stats', {})
        state = ps.get('state')
        if self.cur is not None:
            self._note_events(now)
        if self.cur is None:
            if state == 'printing':
                self._start(now)
            return
        if state == 'complete':
            self._finish(now, 'completed', '')
        elif state in ('cancelled', 'standby'):
            self._finish(now, 'aborted', '')
        elif state == 'error':
            safety = self.status.get('cnc_safety', {})
            reason = str(safety.get('reason') or ps.get('message') or '')
            if safety.get('state') == 'estop':
                if SOFT_ESTOP.search(reason):
                    reason = 'E-STOP'
                self._finish(now, 'estop', reason)
            else:
                self._finish(now, 'error', reason)

    def _note_events(self, now: float) -> None:
        # Lost arcs and failed ignitions of the torch become run events
        tool = self._tool()
        pos = self.status.get('virtual_sdcard', {}).get('file_position')
        line = self.info.line_at(pos) if self.info is not None else None
        for key, attr, kind in (('arc_lost_count', 'base_lost', 'arc_lost'),
                                ('ignite_fail_count', 'base_fail',
                                 'ignite_fail')):
            cnt = int(tool.get(key, 0) or 0)
            base = getattr(self, attr)
            for _ in range(max(0, cnt - base)):
                self.events.append({'ts': now, 'type': kind, 'line': line})
            if cnt > base:
                setattr(self, attr, cnt)

    def shutdown(self, reason: str = '', estop: Optional[bool] = None,
                 now: Optional[float] = None) -> None:
        """The core stopped (E-STOP, fault or disconnect) during a run."""
        now = self.clock() if now is None else now
        if self.cur is None:
            return
        if estop is None:
            estop = bool(ESTOP.search(reason))
        if SOFT_ESTOP.search(reason):
            reason = 'E-STOP'           # not the words of the firmware
        self._finish(now, 'estop' if estop else 'error', reason)

    def checkpoint(self, now: Optional[float] = None) -> None:
        now = self.clock() if now is None else now
        if self.cur is None or self.rid is None:
            return
        self._account(now)
        f = self._snapshot(now, False)
        f.pop('end_ts', None)
        self.db.update_run(self.rid, **f)

    def live(self, now: Optional[float] = None) -> Optional[Dict[str, Any]]:
        now = self.clock() if now is None else now
        if self.cur is None or self.rid is None:
            return None
        self._account(now)
        f = self._snapshot(now, False)
        f.pop('end_ts', None)
        r = self.db.get_run(self.rid) or {}
        r.update(f)
        return r


# ---------------------------------------------------------------- CSV
CSV_HEAD = ['Začiatok', 'Koniec', 'Trvanie', 'Čas rezania', 'Prestoje',
            'Čas oblúka', 'Operátor', 'Zákazka', 'Program', 'Diely',
            'Kusov', 'Materiál', 'Hrúbka [mm]', 'Dĺžka rezu [m]',
            'Prepálení', 'Výsledok', 'Detail', 'Riadok programu',
            'Riadkov programu', 'Straty oblúka', 'Neúspešné zapálenia',
            'Udalosti', 'Poznámka']
RESULT_SK = {'running': 'beží', 'completed': 'dokončené',
             'aborted': 'prerušené', 'estop': 'E-STOP', 'error': 'chyba',
             'interrupted': 'prerušené (výpadok)'}


def fmt_dt(ts: Optional[float]) -> str:
    if not ts:
        return ''
    return time.strftime('%d.%m.%Y %H:%M:%S', time.localtime(ts))


def fmt_dur(sec: Optional[float]) -> str:
    s = int(round(sec or 0))
    return '%d:%02d:%02d' % (s // 3600, s % 3600 // 60, s % 60)


def num_sk(v: float, digits: int = 2) -> str:
    return ('%.*f' % (digits, v)).replace('.', ',')


EVENT_SK = {'arc_lost': 'strata oblúka', 'ignite_fail': 'zapálenie zlyhalo'}


def events_text(raw: Any) -> str:
    try:
        ev = json.loads(raw) if raw else []
    except ValueError:
        return ''
    out = []
    for e in ev:
        t = time.strftime('%H:%M:%S', time.localtime(e.get('ts') or 0))
        ln = (' (riadok %s)' % e['line']) if e.get('line') else ''
        out.append('%s %s%s' % (t, EVENT_SK.get(e.get('type'),
                                                e.get('type')), ln))
    return '; '.join(out)


def csv_export(runs: List[Dict[str, Any]]) -> str:
    """UTF-8 with BOM, ';' separated, decimal comma, dd.mm.yyyy: opens
    correctly in Numbers and Excel with the Slovak settings."""
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=';', quoting=csv.QUOTE_MINIMAL,
                   lineterminator='\r\n')
    w.writerow(CSV_HEAD)
    for r in runs:
        duration = r.get('duration_s') or 0.
        cut = r.get('cut_s') or 0.
        w.writerow([
            fmt_dt(r.get('start_ts')), fmt_dt(r.get('end_ts')),
            fmt_dur(duration), fmt_dur(cut),
            fmt_dur(max(0., duration - cut)), fmt_dur(r.get('arc_s')),
            r.get('operator') or '', r.get('job_no') or '',
            r.get('filename') or '', r.get('parts') or '',
            r.get('pieces') or 0, r.get('material') or '',
            num_sk(r.get('thickness') or 0., 1),
            num_sk((r.get('cut_len_mm') or 0.) / 1000., 2),
            r.get('pierces') or 0,
            RESULT_SK.get(r.get('result') or '', r.get('result') or ''),
            r.get('detail') or '',
            r.get('end_line') if r.get('end_line') is not None else '',
            r.get('total_lines') if r.get('total_lines') is not None else '',
            r.get('arc_lost') or 0, r.get('ignite_fails') or 0,
            events_text(r.get('events')),
            r.get('note') or ''])
    return '﻿' + buf.getvalue()


# ----------------------------------------------------------- component
# ------------------------------------------------------ private data
def is_private_call(name: Any) -> bool:
    # JSON-RPC method or HTTP path
    n = str(name).replace('/', '.').strip('.')
    return n.startswith('server.studio_access.') or (
        n.startswith('server.studio_history.') and 'cost_' in n)


PRIVATE_KEYS = ('rates', 'quotes', 'token', 'company', 'customers',
                'customer', 'offers', 'offer')


def private_request(obj: Any) -> Any:
    if isinstance(obj, dict) and is_private_call(obj.get('method')):
        return dict(obj, params='<sanitized>')
    return obj


def private_response(obj: Any) -> Any:
    # The answer does not say which method it belongs to
    r = obj.get('result') if isinstance(obj, dict) else None
    if isinstance(r, dict) and any(k in r for k in PRIVATE_KEYS):
        return dict(obj, result='<sanitized>')
    return obj


class StudioHistory:
    def __init__(self, config: Any) -> None:
        from ..common import RequestType
        self.server = config.get_server()
        self.eventloop = self.server.get_event_loop()
        path = config.get('db_path', '')
        if not path:
            try:
                data = self.server.get_app_args().get('data_path', '')
            except Exception:
                data = ''
            path = os.path.join(data or os.path.expanduser('~/printer_data'),
                                'unimo_history', 'history.sqlite3')
        self.db_path = path
        self.db = HistoryDB(path)
        self.interrupted = self.db.mark_interrupted()
        self.tracker = RunTracker(self.db)
        self.tracker.materials = self._materials
        self.tracker.load_program = self._load_program
        self._keep_out_of_the_log()
        self.timer = self.eventloop.register_timer(self._tick)
        self.sub_done = False
        self.mat_cache: List[Dict[str, Any]] = []
        for ep, rtypes, cb in [
                ('status', RequestType.GET, self._h_status),
                ('runs', RequestType.GET | RequestType.DELETE,
                 self._h_runs),
                ('summary', RequestType.GET, self._h_summary),
                ('export', RequestType.GET, self._h_export),
                ('prepare', RequestType.POST, self._h_prepare),
                ('update', RequestType.POST, self._h_update),
                ('consumables', RequestType.GET | RequestType.POST,
                 self._h_consumables),
                ('settings', RequestType.GET | RequestType.POST,
                 self._h_settings),
                ('cost_rates', RequestType.GET | RequestType.POST,
                 self._h_cost_rates),
                ('cost_quotes', RequestType.GET | RequestType.POST
                 | RequestType.DELETE, self._h_cost_quotes),
                ('cost_company', RequestType.GET | RequestType.POST,
                 self._h_cost_company),
                ('cost_customers', RequestType.GET | RequestType.POST
                 | RequestType.DELETE, self._h_cost_customers),
                ('cost_offers', RequestType.GET | RequestType.POST
                 | RequestType.DELETE, self._h_cost_offers),
                ('cost_offer_state', RequestType.POST,
                 self._h_cost_offer_state),
                ('backup', RequestType.POST, self._h_backup),
                ('restore', RequestType.POST, self._h_restore)]:
            self.server.register_endpoint(OWN_PREFIX + ep, rtypes, cb)
        for ev, cb in [('server:klippy_started', self._on_started),
                       ('server:klippy_shutdown', self._on_shutdown),
                       ('server:klippy_disconnect', self._on_disconnect)]:
            self.server.register_event_handler(ev, cb)

    @staticmethod
    def _keep_out_of_the_log() -> None:
        # With verbose logging the API server writes requests and answers
        # to its log. Rates, company data, logo and quotes must not get
        # there (neither the PINs of studio_access).
        from ..common import JsonRPC
        from .application import DynamicRequestHandler
        orig_req = JsonRPC._log_request
        orig_resp = JsonRPC._log_response
        orig_http = DynamicRequestHandler._log_debug

        def log_request(rpc, obj, trtype):
            return orig_req(rpc, private_request(obj), trtype)

        def log_response(rpc, obj, trtype):
            return orig_resp(rpc, private_response(obj), trtype)

        def log_http(handler, header, args):
            if is_private_call(handler.api_defintion.endpoint):
                args = '<sanitized>'
            return orig_http(handler, header, args)
        JsonRPC._log_request = log_request
        JsonRPC._log_response = log_response
        DynamicRequestHandler._log_debug = log_http

    async def component_init(self) -> None:
        self.timer.start(CHECKPOINT)
        if self.interrupted:
            logging.info('History: %d runs marked as interrupted',
                         self.interrupted)

    # ------------------------------------------------------ core side
    async def _on_started(self, state: Any) -> None:
        from ..common import KlippyState
        if state != KlippyState.READY:
            return
        kapis = self.server.lookup_component('klippy_apis')
        try:
            names = await kapis.get_object_list()
            sub: Dict[str, Any] = {'print_stats': None,
                                   'virtual_sdcard': ['file_position'],
                                   'cnc_safety': None}
            for n in names:
                if n.startswith('cnc_tool '):
                    sub[n] = ['phase', 'pierce_count', 'material', 'arc_lost_count',
                              'ignite_fail_count']
            res = await kapis.subscribe_objects(sub, self._status)
            self.tracker.machine_type = ''
            try:
                m = await kapis.query_objects({'machine': None})
                self.tracker.machine_type = str(
                    (m.get('machine') or {}).get('type') or '')
            except Exception:
                pass
            self.tracker.status = {k: dict(v) for k, v in res.items()
                                   if isinstance(v, dict)}
            self.sub_done = True
        except self.server.error:
            logging.exception('History: subscription failed')

    async def _status(self, data: Dict[str, Any], _: float) -> None:
        self.tracker.feed(data)

    async def _on_shutdown(self) -> None:
        reason = ''
        try:
            kc = self.server.lookup_component('klippy_connection')
            reason = str(kc.state_message or '')
        except Exception:
            pass
        self.tracker.shutdown(reason)

    async def _on_disconnect(self) -> None:
        self.tracker.shutdown('connection to the core lost', estop=False)

    def _tick(self, eventtime: float) -> float:
        try:
            self.tracker.checkpoint()
        except Exception:
            logging.exception('History: checkpoint failed')
        return eventtime + CHECKPOINT

    def _materials(self) -> List[Dict[str, Any]]:
        return self.mat_cache

    async def _refresh_materials(self) -> None:
        try:
            db = self.server.lookup_component('database')
            v = await db.get_item('unimo_studio', 'materials', None)
            self.mat_cache = v if isinstance(v, list) else []
        except Exception:
            self.mat_cache = []

    def _load_program(self, name: str) -> Optional[ProgramInfo]:
        try:
            fm = self.server.lookup_component('file_manager')
            root = fm.get_directory('gcodes')
            path = os.path.normpath(os.path.join(root, name))
            if not path.startswith(os.path.normpath(root) + os.sep):
                return None
            with open(path, 'r', errors='replace') as f:
                return ProgramInfo(f.read())
        except Exception:
            logging.exception('History: cannot analyse %s', name)
            return None

    # ------------------------------------------------------ requests
    def _caller(self, web_request: Any) -> str:
        acc = self.server.lookup_component('studio_access', None)
        if acc is None:
            return ''
        try:
            return str(acc._req_caller(web_request).get('user') or '')
        except Exception:
            return ''

    @staticmethod
    def _filter(web_request: Any) -> Dict[str, Any]:
        f: Dict[str, Any] = {}
        for k in ('from', 'to'):
            v = web_request.get_float(k, None)
            if v is not None:
                f[k] = v
        for k in ('job', 'operator', 'result', 'q'):
            v = web_request.get_str(k, '')
            if v:
                f[k] = v
        return f

    def _status_obj(self) -> Dict[str, Any]:
        now = time.time()
        cons = [self.db.consumable_status(k, now) for k in CONSUMABLES]
        live = self.tracker.live(now)
        # the running record is saved every CHECKPOINT seconds and is
        # counted in the consumables as well
        return {'running': live, 'consumables': cons,
                'settings': self.db.settings(),
                'recent_jobs': self.db.recent_jobs(),
                'warn': any(c['warn'] != 'ok' for c in cons),
                'tracking': self.sub_done}

    async def _h_status(self, web_request: Any) -> Dict[str, Any]:
        return self._status_obj()

    async def _h_runs(self, web_request: Any) -> Dict[str, Any]:
        from ..common import RequestType
        if web_request.get_request_type() == RequestType.DELETE:
            ids = [int(i) for i in web_request.get_list('ids', [])]
            return {'deleted': self.db.delete_runs(ids)}
        rows, total = self.db.list_runs(
            self._filter(web_request), web_request.get_int('limit', 200),
            web_request.get_int('offset', 0))
        live = self.tracker.live()
        if live is not None:
            for r in rows:
                if r['id'] == live.get('id'):
                    r.update(live)
        return {'runs': rows, 'total': total}

    async def _h_summary(self, web_request: Any) -> Dict[str, Any]:
        flt = self._filter(web_request)
        by = web_request.get_str('by', 'job')
        s = self.db.settings()
        if by == 'job':
            return {'by': 'job', 'rows': self.db.summary_jobs(flt)}
        rows = self.db.summary_period(flt, by)
        shift = float(s.get('shift_hours') or 8.) * 3600.
        for r in rows:
            r['utilization'] = (r['duration_s'] or 0.) / shift \
                if by == 'day' and shift else None
        return {'by': by, 'rows': rows, 'shift_hours': s.get('shift_hours')}

    async def _h_export(self, web_request: Any) -> Dict[str, Any]:
        rows, _ = self.db.list_runs(self._filter(web_request), 100000, 0)
        rows.reverse()
        return {'csv': csv_export(rows), 'rows': len(rows)}

    async def _h_prepare(self, web_request: Any) -> Dict[str, Any]:
        await self._refresh_materials()
        self.tracker.prepare({
            'job_no': web_request.get_str('job_no', '').strip(),
            'operator': self._caller(web_request),
            'material': web_request.get_str('material', ''),
            'thickness': web_request.get_float('thickness', 0.)})
        return {'ok': True}

    async def _h_update(self, web_request: Any) -> Dict[str, Any]:
        rid = web_request.get_int('id')
        run = self.db.get_run(rid)
        if run is None:
            raise self.server.error('Záznam neexistuje || No such record',
                                    404)
        f: Dict[str, Any] = {}
        for k, n in (('note', 400), ('job_no', 60)):
            v = web_request.get_str(k, None)
            if v is not None:
                f[k] = v.strip()[:n]
        v2 = web_request.get_int('pieces', None)
        if v2 is not None:
            f['pieces'] = max(0, min(100000, v2))
        self.db.update_run(rid, **f)
        return {'run': self.db.get_run(rid)}

    async def _h_consumables(self, web_request: Any) -> Dict[str, Any]:
        from ..common import RequestType
        if web_request.get_request_type() == RequestType.POST:
            if self.tracker.running():
                raise self.server.error(
                    'Počas behu programu sa výmena nedá zapísať || Cannot '
                    'log a replacement while a program runs', 409)
            kind = web_request.get_str('kind')
            kinds = list(CONSUMABLES) if kind == 'both' else [kind]
            try:
                self.db.replace(kinds, self._caller(web_request),
                                web_request.get_str('note', '')[:200],
                                time.time())
            except ValueError as e:
                raise self.server.error(str(e), 400)
        now = time.time()
        return {'consumables': [self.db.consumable_status(k, now)
                                for k in CONSUMABLES],
                'events': self.db.consumable_events()}

    async def _h_settings(self, web_request: Any) -> Dict[str, Any]:
        from ..common import RequestType
        if web_request.get_request_type() == RequestType.POST:
            vals = {}
            for k in DEFAULT_SETTINGS:
                v = web_request.get(k, None)
                if v is not None:
                    vals[k] = v
            try:
                return {'settings': self.db.set_settings(vals)}
            except ValueError as e:
                raise self.server.error(str(e), 400)
        return {'settings': self.db.settings()}

    async def _h_cost_rates(self, web_request: Any) -> Dict[str, Any]:
        from ..common import RequestType
        if web_request.get_request_type() == RequestType.POST:
            try:
                self.db.set_rates(web_request.get('rates'))
            except ValueError as e:
                raise self.server.error(str(e), 400)
        return {'rates': self.db.rates()}

    async def _h_cost_quotes(self, web_request: Any) -> Dict[str, Any]:
        from ..common import RequestType
        kind = web_request.get_request_type()
        if kind == RequestType.DELETE:
            return {'deleted': self.db.delete_quote(
                web_request.get_str('job_no'))}
        if kind == RequestType.POST:
            try:
                ok = self.db.save_quote(
                    web_request.get('quote'), self._caller(web_request),
                    time.time(), web_request.get_boolean('overwrite', False))
            except ValueError as e:
                raise self.server.error(str(e), 400)
            return {'saved': ok, 'exists': not ok}
        return {'quotes': self.db.quotes(web_request.get_int('limit', 200))}

    async def _h_cost_company(self, web_request: Any) -> Dict[str, Any]:
        from ..common import RequestType
        if web_request.get_request_type() == RequestType.POST:
            try:
                self.db.set_company(web_request.get('company'))
            except ValueError as e:
                raise self.server.error(str(e), 400)
        return {'company': self.db.company(),
                'next_number': self.db.next_number(time.time())[0]}

    async def _h_cost_customers(self, web_request: Any) -> Dict[str, Any]:
        from ..common import RequestType
        kind = web_request.get_request_type()
        out: Dict[str, Any] = {}
        try:
            if kind == RequestType.DELETE:
                self.db.delete_customer(web_request.get_int('id'))
            elif kind == RequestType.POST:
                out['id'] = self.db.save_customer(web_request.get('customer'))
        except (ValueError, TypeError) as e:
            raise self.server.error(str(e), 400)
        return dict(out, customers=self.db.customers())

    async def _h_cost_offers(self, web_request: Any) -> Dict[str, Any]:
        from ..common import RequestType
        kind = web_request.get_request_type()
        try:
            if kind == RequestType.DELETE:
                return {'deleted': self.db.delete_offer(
                    web_request.get_int('id'))}
            if kind == RequestType.POST:
                oid = self.db.save_offer(
                    web_request.get('offer'), self._caller(web_request),
                    time.time(), web_request.get_boolean('send', False))
                return {'offer': self.db.offer(oid)}
            if web_request.get('id', None) is not None:
                return {'offer': self.db.offer(web_request.get_int('id'))}
        except (ValueError, TypeError) as e:
            raise self.server.error(str(e), 400)
        return {'offers': self.db.offers(web_request.get_int('limit', 500))}

    async def _h_cost_offer_state(self, web_request: Any) -> Dict[str, Any]:
        """state: sent, accepted, rejected, or "version" = a new draft."""
        oid = web_request.get_int('id')
        state = web_request.get_str('state')
        try:
            if state == 'version':
                oid = self.db.new_offer_version(
                    oid, self._caller(web_request), time.time())
            else:
                self.db.set_offer_state(oid, state)
            return {'offer': self.db.offer(oid)}
        except ValueError as e:
            raise self.server.error(str(e), 400)

    async def _h_backup(self, web_request: Any) -> Dict[str, Any]:
        name = re.sub(r'[^\w.-]', '_', web_request.get_str('name', 'backup'))
        # next to the zip of the configuration (config/unimo_backups)
        data = os.path.dirname(os.path.dirname(self.db_path))
        dest = os.path.join(data, 'config', 'unimo_backups',
                            name + '.history.sqlite3')
        await self.eventloop.run_in_thread(self.db.backup_to, dest)
        return {'file': dest}


    async def _h_restore(self, web_request: Any) -> Dict[str, Any]:
        if self.tracker.running():
            raise self.server.error(
                'Počas behu programu sa história nedá obnoviť || Cannot '
                'restore the history while a program runs', 409)
        name = re.sub(r'[^\w.-]', '_', web_request.get_str('name'))
        data = os.path.dirname(os.path.dirname(self.db_path))
        src = os.path.join(data, 'config', 'unimo_backups',
                           name + '.history.sqlite3')
        if not os.path.isfile(src):
            raise self.server.error('Záloha histórie neexistuje || No such '
                                    'history backup', 404)
        try:
            n = await self.eventloop.run_in_thread(self.db.restore_from, src)
        except (ValueError, sqlite3.Error) as e:
            raise self.server.error('%s' % (e,), 400)
        return {'runs': n}


def load_component(config: Any) -> StudioHistory:
    return StudioHistory(config)
