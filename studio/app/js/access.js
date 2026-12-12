// Unimo Studio: access (PIN, role, lock while cutting)
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A convenience lock of the interface against accidental changes, NOT a
// security boundary: anyone on the network can still reach the API. The
// PIN is stored hashed in the machine database (store.js).
//
// Roles: operator (run jobs), setter (+ materials, probing, files),
// admin (+ machine settings, updates, backups, access).
const LEVEL = { operator: 0, setter: 1, admin: 2 };
const NEED = { files_delete: 1, materials: 1, probe: 1, tools: 1,
  settings: 2 };

// FNV-1a 32 bit, salted: enough to not keep the PIN in plain text
export function pinHash(pin) {
  let h = 0x811c9dc5;
  for (const ch of 'unimo-studio:' + pin) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

export class Access {
  constructor(store) {
    this.store = store;
    this.unlocked = false;   // admin until locked again (this panel only)
  }

  hasPin() {
    return !!this.store.get('pin_hash', '');
  }

  // Role of this panel: without a PIN everybody is admin
  role() {
    if (!this.hasPin() || this.unlocked) return 'admin';
    return this.store.get('default_role', 'operator');
  }

  can(action) {
    return LEVEL[this.role()] >= (NEED[action] || 0);
  }

  unlock(pin) {
    this.unlocked = pinHash(pin) === this.store.get('pin_hash', '');
    return this.unlocked;
  }

  lock() {
    this.unlocked = false;
  }

  lockWhileCutting() {
    return !!this.store.get('lock_cutting', true);
  }

  async setPin(pin) {
    await this.store.set('pin_hash', pin ? pinHash(pin) : '');
    this.unlocked = !!pin;
  }
}
