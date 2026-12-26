// Unimo Studio: machine-wide data in the API server database
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Shared by every panel connected to the machine (materials, access
// settings), unlike settings.js which keeps per-browser display options.

const NAMESPACE = 'unimo_studio';

export class Store extends EventTarget {
  constructor(api) {
    super();
    this.api = api;
    this.data = {};
  }

  async load() {
    try {
      const r = await this.api.call('server.database.get_item',
                                    { namespace: NAMESPACE });
      this.data = r.value || {};
    } catch (e) {
      this.data = {};   // namespace does not exist yet
    }
    this.loaded = true;
    this.dispatchEvent(new Event('change'));
  }

  get(key, def) {
    return key in this.data ? this.data[key] : def;
  }

  async set(key, value) {
    this.data[key] = value;
    await this.api.call('server.database.post_item',
                        { namespace: NAMESPACE, key, value });
    this.dispatchEvent(new Event('change'));
  }
}
