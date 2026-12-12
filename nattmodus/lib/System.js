'use strict';

const POLL_MS = 60 * 1000;

const pct = (used, total) => (total > 0 ? Math.max(0, Math.min(100, Math.round((used / total) * 100))) : null);

/**
 * Homey-systemet som sensorer: CPU-last, minne, lagring, oppetid, enheter (og hvor mange som er offline), versjon.
 * Alle kall er valgfrie – mangler et felt (eldre Homey, Homey Bridge), blir sensoren stående tom.
 */
class System {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    this.data = {};
    this.timer = null;
  }

  start() {
    this.poll().catch(this.app.error);
    this.timer = this.homey.setInterval(() => this.poll().catch(this.app.error), POLL_MS);
  }

  async safe(fn) {
    try { return await fn(); } catch (err) { return null; }
  }

  async poll() {
    const api = this.app.api;
    const [info, mem, sto, devices] = await Promise.all([
      this.safe(() => api.system.getInfo()),
      this.safe(() => api.system.getMemoryInfo()),
      this.safe(() => api.system.getStorageInfo()),
      this.safe(() => api.devices.getDevices()),
    ]);
    const d = {};
    if (info) {
      const cpus = Array.isArray(info.cpus) ? info.cpus.length : Number(info.cpus) || 0;
      const load = Array.isArray(info.loadavg) ? info.loadavg[0] : null;
      if (load != null && cpus) d.cpu = Math.max(0, Math.min(100, Math.round((load / cpus) * 100)));
      if (info.uptime != null) d.uptime = Math.floor(Number(info.uptime) / 3600);
      d.version = info.homeyVersion || info.softwareVersion || this.homey.version;
      if (d.memory == null && info.totalmem) d.memory = pct(info.totalmem - info.freemem, info.totalmem);
    }
    if (mem && mem.total) d.memory = pct(mem.total - (mem.free != null ? mem.free : mem.total - (mem.used || 0)), mem.total);
    if (sto && sto.total) d.storage = pct(sto.total - (sto.free != null ? sto.free : sto.total - (sto.used || 0)), sto.total);
    if (devices) {
      const list = Object.values(devices).filter(Boolean);
      d.devices = list.length;
      d.offline = list.filter((x) => x.available === false).length;
      d.offlineNames = list.filter((x) => x.available === false).map((x) => x.name).slice(0, 20);
    }
    if (!d.version) d.version = this.homey.version;
    this.data = d;
    this.app.refresh();
  }

}

module.exports = System;
