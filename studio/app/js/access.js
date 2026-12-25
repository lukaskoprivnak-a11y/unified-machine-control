// Unimo Studio: roles (operator / admin) checked by the API server
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The roles are enforced by the API server component studio_access
// (link/components/studio_access.py): this module only shows the state,
// logs in with a PIN and hides what the role may not do. Without that
// component (not installed) nothing is protected and every panel has
// full access - the settings say so.
//
// Roles: operator (run jobs, jog, zero, probe, sheet map, load programs,
// select materials, overrides), admin (+ configuration, tool and
// material tables, firmware, updates, backups, users and PINs).
const LEVEL = { operator: 0, admin: 1 };
const NEED = { files_delete: 1, materials: 1, probe: 0, tools: 1,
  settings: 1 };
const TOKEN_KEY = 'studio_access_token';
const STAY_KEY = 'studio_stay_logged_in';   // device choice (kiosk, tablet)
const TOUCH_MS = 20000;            // activity ping at most this often

export class Access extends EventTarget {
  constructor(store, api) {
    super();
    this.store = store;
    this.api = api;
    this.state = null;             // status from the server, null = none
    this.installed = null;         // component present (null = unknown)
    this.lastTouch = 0;
  }

  token() {
    try {
      return sessionStorage.getItem(TOKEN_KEY)
        || localStorage.getItem(TOKEN_KEY) || '';
    } catch (e) { return ''; }
  }

  // persist: keep the login on this device (survives closing the tab)
  setToken(tok, persist) {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(TOKEN_KEY);
      if (tok) (persist ? localStorage : sessionStorage)
        .setItem(TOKEN_KEY, tok);
    } catch (e) { /* private mode */ }
  }

  // The last choice of "stay logged in" on this device
  stayPreferred() {
    try { return localStorage.getItem(STAY_KEY) === '1'; }
    catch (e) { return false; }
  }

  setStayPreferred(on) {
    try { localStorage.setItem(STAY_KEY, on ? '1' : '0'); }
    catch (e) { /* private mode */ }
  }

  remembered() {
    return !!(this.state && this.state.remember);
  }

  changed() {
    this.dispatchEvent(new Event('change'));
  }

  // After every (re)connect: resume the session of this browser tab
  async connected() {
    const tok = this.token();
    if (tok) {
      try {
        this.state = await this.api.call('server.studio_access.resume',
                                          { token: tok });
        this.installed = true;
        this.changed();
        return;
      } catch (e) {
        this.setToken('');
      }
    }
    await this.refresh();
  }

  async refresh() {
    try {
      this.state = await this.api.call('server.studio_access.status');
      this.installed = true;
      this.loadProfileFlags();
    } catch (e) {
      // Method not found: the server has no role protection
      this.installed = /not found|404|-32601/i.test(e.message)
        ? false : this.installed;
      this.state = null;
    }
    this.changed();
  }

  role() {
    if (!this.installed || !this.state) return 'admin';
    return this.state.role === 'admin' ? 'admin' : 'operator';
  }

  user() {
    return (this.state && this.state.user) || '';
  }

  loggedIn() {
    return !!(this.state && this.state.logged_in);
  }

  // Anybody logged in may run the machine; without a login a panel only
  // watches and stops (the server checks it, see studio_access.py)
  mayAct() {
    return !this.installed || this.setupMode() || this.loggedIn();
  }

  setupMode() {
    return !!(this.state && this.state.setup_mode);
  }

  remaining() {
    return this.state ? this.state.remaining : null;
  }

  can(action) {
    return LEVEL[this.role()] >= (NEED[action] || 0);
  }

  async login(pin, remember) {
    const r = await this.api.call('server.studio_access.login',
                                  { pin, remember: !!remember });
    this.setToken(r.token, !!remember);
    this.setStayPreferred(!!remember);
    this.state = r;
    this.changed();
    return r;
  }

  async logout() {
    try {
      this.state = await this.api.call('server.studio_access.logout');
    } catch (e) { /* refresh below */ }
    this.setToken('');
    await this.refresh();
  }

  // Inactivity logout of an admin, seconds (0 = never)
  timeoutSec() {
    return this.state ? this.state.admin_timeout : null;
  }

  async setTimeoutSec(sec) {
    const r = await this.api.call('server.studio_access.post_settings',
                                  { admin_timeout: sec });
    await this.refresh();
    return r;
  }

  // The two separate permissions for profiles on a real machine (the
  // server keeps them, both off by default): a dry run and burning
  profileFlags() {
    return this.profile || { allow_dry: false, allow_burn: false,
      simulated: false };
  }

  async loadProfileFlags() {
    try {
      this.profile = await this.api.call(
        'server.studio_access.get_profile_settings');
    } catch (e) { this.profile = null; }
    this.changed();
  }

  async setProfileFlag(key, on) {
    this.profile = await this.api.call(
      'server.studio_access.post_profile_settings', { [key]: on });
    this.changed();
    return this.profile;
  }

  // Keeps an admin session alive while somebody uses this panel
  activity() {
    if (!this.loggedIn() || this.role() !== 'admin') return;
    const now = Date.now();
    if (now - this.lastTouch < TOUCH_MS) return;
    this.lastTouch = now;
    this.api.call('server.studio_access.touch').then((r) => {
      this.state = r;
    }).catch(() => {});
  }

  users() {
    return this.api.call('server.studio_access.get_users').then((r) => r.users);
  }

  saveUser(name, role, pin) {
    const p = { name, role };
    if (pin) p.pin = pin;
    return this.api.call('server.studio_access.post_users', p);
  }

  deleteUser(name) {
    return this.api.call('server.studio_access.delete_users', { name });
  }

  audit(limit) {
    return this.api.call('server.studio_access.audit', { limit: limit || 50 })
      .then((r) => r.entries);
  }

  lockWhileCutting() {
    return !!this.store.get('lock_cutting', true);
  }
}
