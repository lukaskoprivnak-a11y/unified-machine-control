// Unimo Studio: the stock of bar remnants (tubes) kept on the machine
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Like the sheet remnants: one entry of the API server database per
// remnant (namespace below), so two panels never overwrite each other's
// list, and it is saved with the backups of the database. It lives on the
// machine and in the backups, never in the repository. Operators may add
// remnants and change their state, deleting is offered to the admin only.
export const NS = 'unimo_bar_rests';
export const STATES = ['free', 'used', 'scrap'];

const text = (x, n) => String(x === undefined || x === null ? '' : x)
  .slice(0, n);

// The next free label: T-001, T-002...
export function nextLabel(list) {
  let n = 0;
  for (const r of list) {
    const m = /^T-(\d+)$/.exec(r.label || '');
    if (m) n = Math.max(n, Number(m[1]));
  }
  return 'T-' + String(n + 1).padStart(3, '0');
}

// Data read from the database: only what can be used, no surprises
export function clean(id, v) {
  if (!v || !(v.length > 0) || typeof v.key !== 'string' || !v.key) return null;
  return { id, label: text(v.label, 20) || id, key: v.key.slice(0, 60),
    kind: v.kind === 'rect' ? 'rect' : 'tube', dims: text(v.dims, 40),
    material: text(v.material, 60), length: Number(v.length),
    place: text(v.place, 40), note: text(v.note, 120),
    state: STATES.includes(v.state) ? v.state : 'free',
    created: Number(v.created) || 0, changed: Number(v.changed) || 0,
    user: text(v.user, 40), from: text(v.from, 60),
    // for step 0.8.0 (nothing is read from it yet)
    reserved: v.reserved && typeof v.reserved === 'object' ? v.reserved
      : {} };
}

// A new record from the remainder of a bar of a plan
export function fromBar(bar, group, list, o) {
  const now = Math.round((o.now || Date.now()) / 1000);
  return { id: 'b' + (o.now || Date.now()).toString(36)
    + Math.floor((o.rnd === undefined ? Math.random() : o.rnd) * 1296)
      .toString(36), label: nextLabel(list), key: group.key,
  kind: group.kind, dims: group.dims, material: group.material,
  length: bar.restLen, place: o.place || '', note: o.note || '',
  state: bar.keep ? 'free' : 'scrap', created: now, changed: now,
  user: o.user || '', from: o.from || '', reserved: {} };
}

export class BarRests {
  // api: {call(method, params)}; user(): the name for the record
  constructor(api, user) {
    this.api = api;
    this.user = user || (() => '');
    this.list = [];
    this.err = '';
  }

  async load() {
    try {
      const r = await this.api.call('server.database.get_item',
        { namespace: NS });
      this.list = Object.entries(r.value || {}).map(([id, v]) =>
        clean(id, v)).filter((x) => x);
      this.err = '';
    } catch (e) {
      this.list = [];
      // the namespace exists only after the first remnant
      this.err = /not found/i.test(e.message) ? '' : e.message;
    }
  }

  async put(r) {
    const v = Object.assign({}, r);
    delete v.id;
    await this.api.call('server.database.post_item',
      { namespace: NS, key: r.id, value: v });
  }

  async remove(id) {
    await this.api.call('server.database.delete_item',
      { namespace: NS, key: id });
  }

  async setState(id, state) {
    await this.load();
    const r = this.list.find((x) => x.id === id);
    if (!r) return;
    await this.put(Object.assign({}, r, { state,
      changed: Math.round(Date.now() / 1000) }));
    await this.load();
  }

  // the remainder of a bar of the plan goes to the stock (one tap); the
  // remnant the bar was cut from is used up
  async saveBar(bar, group, from) {
    await this.load();
    const rec = fromBar(bar, group, this.list, { user: this.user(), from });
    await this.put(rec);
    if (bar.restId) await this.setState(bar.restId, 'used');
    await this.load();
    return rec;
  }
}
