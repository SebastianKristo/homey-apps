'use strict';

// Brann og vann overvåkes hele døgnet, uansett om innbruddsalarmen er av, hjemme eller borte.
const SAFETY_CAPS = {
  fire: ['alarm_smoke', 'alarm_fire', 'alarm_heat', 'alarm_co'],
  water: ['alarm_water'],
};
const TYPES = Object.keys(SAFETY_CAPS);

function capType(cap) {
  const base = String(cap).split('.')[0];
  return TYPES.find(t => SAFETY_CAPS[t].includes(base)) || null;
}

// [{ cap, type }] for en enhet
function safetyCaps(device) {
  return (device.capabilities || []).map(cap => ({ cap, type: capType(cap) })).filter(c => c.type);
}

/**
 * Ren tilstand for brann- og vannalarm: én hendelse per type. Den første sensoren starter
 * hendelsen, flere sensorer legges til den samme, og den er over når ingen sensor melder lenger.
 * Varselet gjentas til noen kvitterer.
 *
 * state: { fire: { sensors: { id: { name, zone, cap, since } }, startedAt, acknowledged, lastNotifyAt }, water: … }
 */
class SafetyCore {

  constructor(state) {
    this.state = state && typeof state === 'object' ? state : {};
    for (const t of TYPES) {
      const s = this.state[t] || {};
      this.state[t] = {
        sensors: s.sensors || {},
        startedAt: s.startedAt ?? null,
        acknowledged: Boolean(s.acknowledged),
        lastNotifyAt: s.lastNotifyAt ?? null,
      };
    }
  }

  active(type) {
    return Object.keys(this.state[type].sensors).length > 0;
  }

  names(type) {
    return Object.values(this.state[type].sensors).map(s => s.name).join(', ');
  }

  // En sensor melder (true) eller melder ikke lenger (false). Returnerer hendelsene som fulgte.
  set(type, sensor, on, now) {
    const s = this.state[type];
    if (!s) return [];
    const known = Object.prototype.hasOwnProperty.call(s.sensors, sensor.id);
    if (on) {
      if (known) return [];
      const first = !this.active(type);
      s.sensors[sensor.id] = { name: sensor.name, zone: sensor.zone || '', cap: sensor.cap || '', since: now };
      if (!first) return [{ kind: 'joined', type, sensor }];
      Object.assign(s, { startedAt: now, acknowledged: false, lastNotifyAt: now });
      return [{ kind: 'started', type, sensor }];
    }
    if (!known) return [];
    delete s.sensors[sensor.id];
    if (this.active(type)) return [];
    const minutes = s.startedAt !== null ? Math.round((now - s.startedAt) / 60000) : 0;
    Object.assign(s, { startedAt: null, acknowledged: false, lastNotifyAt: null });
    return [{ kind: 'cleared', type, sensor, minutes }];
  }

  // Sensorer som ikke lenger skal overvåkes (slettet, valgt bort, typen slått av)
  drop(type, keep, now) {
    const events = [];
    for (const [id, s] of Object.entries(this.state[type].sensors)) {
      if (!keep(id)) events.push(...this.set(type, { id, name: s.name, zone: s.zone }, false, now));
    }
    return events;
  }

  // Gjenta varselet mens hendelsen pågår og ingen har kvittert
  tick(now, repeatMs) {
    const events = [];
    for (const type of TYPES) {
      const s = this.state[type];
      if (!this.active(type) || s.acknowledged || !(repeatMs > 0)) continue;
      if (now - (s.lastNotifyAt ?? s.startedAt ?? now) < repeatMs) continue;
      s.lastNotifyAt = now;
      events.push({ kind: 'repeat', type, sensors: this.names(type), minutes: Math.round((now - s.startedAt) / 60000) });
    }
    return events;
  }

  // Kvittering stopper gjentatte varsler og sirener. Sensorene avstilles ikke.
  acknowledge(type) {
    const s = this.state[type];
    if (!s || !this.active(type) || s.acknowledged) return false;
    s.acknowledged = true;
    return true;
  }

  // Skal sirener stå på for denne typen nå?
  sounding(type) {
    return this.active(type) && !this.state[type].acknowledged;
  }

  status() {
    const out = {};
    for (const type of TYPES) {
      const s = this.state[type];
      out[type] = {
        active: this.active(type),
        acknowledged: s.acknowledged,
        startedAt: s.startedAt,
        sensors: Object.entries(s.sensors).map(([id, v]) => ({ id, ...v })),
      };
    }
    return out;
  }

}

/**
 * Følger alle røyk-, varme-, CO- og vannsensorer i Homey og kobler SafetyCore til varsler,
 * sirener, tastatur, vannstopp og Flow-kort.
 */
class SafetyMonitor {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    this.core = new SafetyCore(this.homey.settings.get('safety'));
    this.watched = new Map(); // deviceId -> { name, zone, instances, caps }
    this.queue = Promise.resolve();
    this.timer = this.homey.setInterval(() => this.run(() => this.core.tick(Date.now(), this.repeatMs())), 30 * 1000);
  }

  get config() { return this.app.config.safety; }

  repeatMs() { return Math.max(0, Number(this.config.repeatMinutes) || 0) * 60000; }

  wanted(type, id) {
    const c = this.config[type];
    return Boolean(c && c.enabled && !(c.exclude || []).includes(id));
  }

  save() {
    this.homey.settings.set('safety', this.core.state);
    this.app.onSafetyChanged();
  }

  // Hendelsene behandles én om gangen, så to sensorer som slår ut samtidig ikke går i beina på hverandre
  run(fn) {
    this.queue = this.queue.then(async () => {
      const events = fn() || [];
      if (!events.length) return;
      this.save();
      for (const ev of events) await this.handle(ev).catch(this.app.error);
    }).catch(this.app.error);
    return this.queue;
  }

  // Kalles fra sensorovervåkingen hvert minutt med ferske enheter
  sync(devices, zones) {
    const own = `homey:app:${this.homey.manifest.id}`;
    const now = Date.now();
    const seen = new Set();
    for (const d of Object.values(devices)) {
      if (String(d.driverId || '').startsWith(own) || String(d.driverUri || '').startsWith(own)) continue;
      const caps = safetyCaps(d).filter(c => this.wanted(c.type, d.id));
      if (!caps.length) continue;
      seen.add(d.id);
      const zone = (zones[d.zone] && zones[d.zone].name) || '';
      let w = this.watched.get(d.id);
      if (w && w.caps.join() !== caps.map(c => c.cap).join()) { this.unwatch(d.id); w = null; }
      if (!w) {
        w = { name: d.name, zone, caps: caps.map(c => c.cap), instances: [] };
        for (const c of caps) {
          try {
            w.instances.push(d.makeCapabilityInstance(c.cap, value => this.onValue(d.id, c, value)));
          } catch (err) {
            this.app.error(`Kunne ikke følge ${d.name}/${c.cap}:`, err.message || err);
          }
        }
        this.watched.set(d.id, w);
        this.app.log(`Følger ${d.name} for ${[...new Set(caps.map(c => c.type))].join(' og ')}`);
      }
      w.name = d.name;
      w.zone = zone;
      // Verdien slik den står nå: fanger opp hendelser som gikk tapt, og det som alt sto på ved oppstart
      for (const c of caps) {
        const obj = d.capabilitiesObj && d.capabilitiesObj[c.cap];
        if (obj && typeof obj.value === 'boolean') this.onValue(d.id, c, obj.value);
      }
    }
    for (const id of [...this.watched.keys()]) if (!seen.has(id)) this.unwatch(id);
    for (const type of TYPES) {
      this.run(() => this.core.drop(type, id => {
        const w = this.watched.get(id);
        return Boolean(w && w.caps.some(cap => capType(cap) === type));
      }, now));
    }
  }

  unwatch(id) {
    const w = this.watched.get(id);
    if (!w) return;
    for (const inst of w.instances) {
      try { inst.destroy(); } catch (e) { /* ignorer */ }
    }
    this.watched.delete(id);
  }

  onValue(id, c, value) {
    if (typeof value !== 'boolean') return; // ukjent verdi sier ingenting
    const w = this.watched.get(id);
    if (!w) return;
    w.values = w.values || {};
    w.values[c.cap] = value;
    // En enhet med både røyk og CO er rolig først når ingen av dem melder
    const on = w.caps.some(cap => capType(cap) === c.type && w.values[cap] === true);
    this.run(() => this.core.set(c.type, { id, name: w.name, zone: w.zone, cap: c.cap }, on, Date.now()));
  }

  acknowledge(type, who) {
    const types = type === 'any' || !type ? TYPES : [type];
    let done = false;
    for (const t of types) {
      if (!this.core.acknowledge(t)) continue;
      done = true;
      this.app.addLog(this.app.t('log.safety_ack', { type: this.app.t(`safety.${t}`), user: who || '' }));
    }
    if (done) {
      this.save();
      this.app.applySirens().catch(this.app.error);
      this.app.updateKeypads(this.app.engine.state);
    }
    return done;
  }

  // Skal sirenene gå på grunn av brann eller vann?
  sirenWanted() {
    return TYPES.some(t => this.config[t] && this.config[t].sirens && this.core.sounding(t));
  }

  async handle(ev) {
    const app = this.app;
    const typeName = app.t(`safety.${ev.type}`);
    const tokens = () => ({
      type: typeName,
      type_id: ev.type,
      sensor: ev.sensor ? ev.sensor.name : '',
      zone: ev.sensor ? ev.sensor.zone || '' : '',
      sensors: this.core.names(ev.type),
    });
    if (ev.kind === 'started') {
      const text = app.t(`notify.safety_${ev.type}`, { sensor: ev.sensor.name, zone: ev.sensor.zone });
      app.addLog(text);
      await app.applySirens();
      if (ev.type === 'fire') app.keypadsAlarm(String(ev.sensor.cap).startsWith('alarm_co') ? 'co' : 'smoke');
      const closed = ev.type === 'water' ? await this.closeValves() : '';
      await Promise.all([
        app.notify('alarm', closed ? `${text} ${app.t('notify.safety_valves', { valves: closed })}` : text),
        app.triggers.safetyStarted.trigger(tokens(), { type: ev.type }).catch(app.error),
      ]);
    } else if (ev.kind === 'joined') {
      const text = app.t('notify.safety_also', { type: typeName, sensor: ev.sensor.name, zone: ev.sensor.zone });
      app.addLog(text);
      await app.notify('alarm', text);
    } else if (ev.kind === 'repeat') {
      await app.notify('alarm', app.t('notify.safety_repeat', { type: typeName, sensors: ev.sensors, minutes: ev.minutes }));
    } else if (ev.kind === 'cleared') {
      const text = app.t('notify.safety_cleared', { type: typeName, minutes: ev.minutes });
      app.addLog(text);
      await app.applySirens();
      app.updateKeypads(app.engine.state);
      await Promise.all([
        app.notify('alarm', text),
        app.triggers.safetyCleared.trigger(tokens(), { type: ev.type }).catch(app.error),
      ]);
    }
  }

  // Steng vannet. Ventilene åpnes aldri av appen igjen: det gjør du selv når lekkasjen er funnet.
  async closeValves() {
    const ids = (this.config.water && this.config.water.valves) || [];
    const closed = [];
    await Promise.all(ids.map(async deviceId => {
      try {
        await this.app.api.devices.setCapabilityValue({ deviceId, capabilityId: 'onoff', value: false });
        const d = await this.app.api.devices.getDevice({ id: deviceId }).catch(() => null);
        closed.push(d ? d.name : deviceId);
      } catch (err) {
        this.app.error(`Ventil ${deviceId}:`, err.message || err);
        this.app.addLog(this.app.t('log.safety_valve_failed', { valve: deviceId, error: err.message || String(err) }));
      }
    }));
    return closed.join(', ');
  }

  status() {
    return this.core.status();
  }

}

module.exports = { SafetyCore, SafetyMonitor, safetyCaps, capType, SAFETY_CAPS, TYPES };
