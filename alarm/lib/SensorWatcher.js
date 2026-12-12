'use strict';

const { EventEmitter } = require('events');

// Kapabiliteter som regnes som "aktivitet" (dør/vindu åpnet, bevegelse, person på kamera osv.)
const TRIGGER_CAPS = ['alarm_contact', 'alarm_motion', 'alarm_vibration', 'alarm_occupancy', 'alarm_presence'];
const TRIGGER_PATTERN = /^alarm_.*(person|human|vehicle|intrusion|line_?cross|smart)/i;

function triggerCaps(device) {
  return (device.capabilities || []).filter(c => TRIGGER_CAPS.includes(c.split('.')[0]) || TRIGGER_PATTERN.test(c));
}

/**
 * Følger de valgte sensorene via Homey Web API og sender ut hendelser.
 *
 * Det viktige her er utfallsfilteret: en sensor som er offline, nettopp har koblet seg til igjen,
 * eller går fra "ukjent" til "åpen", sendes videre som *mistenkelig*. Alarmmotoren lar aldri en
 * mistenkelig hendelse alene utløse alarmen – den må bekreftes av en annen sensor.
 *
 * Hendelser:
 *  - activity { id, name, zone, cap, suspicious: null | 'offline' | 'reconnected' | 'unknown_state' }
 *  - clear    { id, name, cap }
 *  - offline / online / offline_long { id, name, zone, minutes }
 *  - tamper / battery { id, name, zone, level }
 */
class SensorWatcher extends EventEmitter {

  constructor(app) {
    super();
    this.app = app;
    this.homey = app.homey;
    this.watched = new Map();
    this.zones = {};
  }

  get api() { return this.app.api; }

  get config() { return this.app.config; }

  async start() {
    await this.api.devices.connect();
    this.api.devices.on('device.update', d => this.onDeviceUpdate(d));
    this.api.devices.on('device.delete', d => this.unwatch(d && d.id));
    await this.sync();
    // Jevnlig kontroll: fanger opp endringer i oppsettet, tapte hendelser og nye/slettede enheter.
    this.timer = this.homey.setInterval(() => this.sync().catch(this.app.error), 60 * 1000);
  }

  async sync() {
    // $cache: false gir ferske verdier fra Homey, så vi kan fange opp hendelser som gikk tapt
    const [devices, zones] = await Promise.all([this.api.devices.getDevices({ $cache: false }), this.api.zones.getZones()]);
    this.zones = zones;
    if (this.app.safety) this.app.safety.sync(devices, zones);
    const wanted = new Set(Object.keys(this.config.sensors));
    for (const id of [...this.watched.keys()]) {
      if (!wanted.has(id) || !devices[id]) this.unwatch(id);
    }
    for (const id of wanted) {
      const d = devices[id];
      if (!d) continue;
      if (this.watched.has(id)) this.refresh(d);
      else this.watch(d);
    }
  }

  zoneName(d) {
    return (this.zones[d.zone] && this.zones[d.zone].name) || '';
  }

  watch(d) {
    const caps = triggerCaps(d);
    const extra = ['alarm_tamper', 'measure_battery', 'alarm_battery'].filter(c => (d.capabilities || []).includes(c));
    const now = Date.now();
    const w = {
      id: d.id,
      name: d.name,
      zone: this.zoneName(d),
      caps,
      values: {},
      lastEventAt: {},
      instances: [],
      available: d.available !== false,
      // Ved oppstart vet vi ikke når den sist var borte; regn den som stabil.
      availableSince: d.available !== false ? 0 : null,
      unavailableSince: d.available === false ? now : null,
      offlineTimer: null,
      offlineNotified: false,
      batteryLow: false,
    };
    for (const cap of [...caps, ...extra]) {
      const obj = d.capabilitiesObj && d.capabilitiesObj[cap];
      w.values[cap] = obj ? obj.value : null;
      w.lastEventAt[cap] = now;
      try {
        w.instances.push(d.makeCapabilityInstance(cap, value => this.onValue(w, cap, value, 'event')));
      } catch (err) {
        this.app.error(`Kunne ikke følge ${d.name}/${cap}:`, err.message || err);
      }
    }
    this.watched.set(d.id, w);
    if (!w.available) this.scheduleOfflineNotice(w);
    this.app.log(`Følger ${d.name} (${caps.join(', ') || 'ingen aktivitetskapabiliteter'})`);
  }

  unwatch(id) {
    const w = id && this.watched.get(id);
    if (!w) return;
    for (const inst of w.instances) {
      try { inst.destroy(); } catch (e) { /* ignorer */ }
    }
    if (w.offlineTimer) this.homey.clearTimeout(w.offlineTimer);
    this.watched.delete(id);
  }

  // Jevnlig kontroll: navn/rom, tilgjengelighet og verdier vi kan ha gått glipp av.
  refresh(d) {
    const w = this.watched.get(d.id);
    if (!w) return;
    w.name = d.name;
    w.zone = this.zoneName(d);
    this.onAvailability(w, d.available !== false);
    for (const cap of Object.keys(w.values)) {
      const obj = d.capabilitiesObj && d.capabilitiesObj[cap];
      if (!obj) continue;
      const updated = obj.lastUpdated ? new Date(obj.lastUpdated).valueOf() : 0;
      // Bare nyere verdier enn den siste hendelsen vi fikk, og bare ferske (unngår gamle cache-verdier).
      if (obj.value !== w.values[cap] && updated > w.lastEventAt[cap] && Date.now() - updated < 2 * 60 * 1000) {
        this.app.log(`Fanget opp tapt hendelse: ${w.name} ${cap}=${obj.value}`);
        this.onValue(w, cap, obj.value, 'poll');
      }
    }
  }

  onDeviceUpdate(d) {
    const w = d && this.watched.get(d.id);
    if (!w) return;
    if (d.name) w.name = d.name;
    if (d.zone) w.zone = this.zoneName(d);
    if (typeof d.available === 'boolean') this.onAvailability(w, d.available);
  }

  onAvailability(w, available) {
    if (available === w.available) return;
    const now = Date.now();
    w.available = available;
    if (!available) {
      w.unavailableSince = now;
      this.app.log(`${w.name} er offline`);
      this.emit('offline', this.info(w));
      this.scheduleOfflineNotice(w);
    } else {
      const minutes = w.unavailableSince ? Math.round((now - w.unavailableSince) / 60000) : 0;
      w.availableSince = now;
      w.unavailableSince = null;
      if (w.offlineTimer) this.homey.clearTimeout(w.offlineTimer);
      w.offlineTimer = null;
      this.app.log(`${w.name} er tilbake etter ${minutes} min`);
      this.emit('online', { ...this.info(w), minutes, notified: w.offlineNotified });
      w.offlineNotified = false;
    }
  }

  scheduleOfflineNotice(w) {
    if (w.offlineTimer) return;
    const ms = Math.max(1, this.config.dropout.offlineNotifyMinutes) * 60 * 1000;
    w.offlineTimer = this.homey.setTimeout(() => {
      w.offlineTimer = null;
      if (w.available) return;
      w.offlineNotified = true;
      this.emit('offline_long', { ...this.info(w), minutes: Math.round((Date.now() - w.unavailableSince) / 60000) });
    }, ms);
  }

  info(w) {
    return { id: w.id, name: w.name, zone: w.zone };
  }

  onValue(w, cap, value, source) {
    const now = Date.now();
    const prev = w.values[cap];
    w.values[cap] = value;
    w.lastEventAt[cap] = now;

    if (cap === 'alarm_tamper') {
      if (value === true && prev !== true) this.emit('tamper', this.info(w));
      return;
    }
    if (cap === 'measure_battery' || cap === 'alarm_battery') {
      const low = cap === 'alarm_battery' ? value === true : typeof value === 'number' && value <= 15;
      const ok = cap === 'alarm_battery' ? value === false : typeof value === 'number' && value >= 30;
      if (low && !w.batteryLow) {
        w.batteryLow = true;
        this.emit('battery', { ...this.info(w), level: typeof value === 'number' ? value : null });
      } else if (ok) {
        w.batteryLow = false;
      }
      return;
    }

    // null/undefined = sensoren vet ikke selv hva den er (typisk under eller rett etter et utfall)
    if (value === null || value === undefined) {
      this.app.log(`${w.name}: ${cap} ble ukjent – ignorert`);
      return;
    }
    if (value !== true) {
      if (prev === true) this.emit('clear', { ...this.info(w), cap });
      return;
    }
    if (prev === true) return; // samme verdi meldt på nytt (vanlig når Zigbee-sensorer kobler seg til igjen)

    let suspicious = null;
    if (!w.available) suspicious = 'offline';
    else if (w.availableSince && now - w.availableSince < this.config.dropout.graceSeconds * 1000) suspicious = 'reconnected';
    else if (prev === null || prev === undefined) suspicious = 'unknown_state';

    this.app.log(`Aktivitet: ${w.name} ${cap}${suspicious ? ` (mistenkelig: ${suspicious})` : ''} [${source}]`);
    this.emit('activity', { ...this.info(w), cap, suspicious });
  }

  // Sensorer som er aktive (åpen/bevegelse) akkurat nå
  activeSensors() {
    return [...this.watched.values()]
      .filter(w => w.available && w.caps.some(c => w.values[c] === true))
      .map(w => this.info(w));
  }

  offlineSensors() {
    return [...this.watched.values()].filter(w => !w.available).map(w => this.info(w));
  }

  snapshot() {
    return [...this.watched.values()].map(w => ({
      ...this.info(w),
      available: w.available,
      active: w.caps.some(c => w.values[c] === true),
      unknown: w.caps.length > 0 && w.caps.every(c => w.values[c] === null || w.values[c] === undefined),
      battery: typeof w.values.measure_battery === 'number' ? w.values.measure_battery : null,
      reconnectedAt: w.availableSince || null,
      offlineSince: w.unavailableSince,
    }));
  }

}

module.exports = { SensorWatcher, triggerCaps };
