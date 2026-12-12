'use strict';

const Homey = require('homey');
const { HomeyAPI } = require('homey-api');
const { merge } = require('./lib/config');
const { SensorWatcher, triggerCaps } = require('./lib/SensorWatcher');
const AlarmEngine = require('./lib/AlarmEngine');
const Notifier = require('./lib/Notifier');
const { Privacy, isUnifiCamera } = require('./lib/Privacy');
const { SafetyMonitor, safetyCaps, TYPES: SAFETY_TYPES } = require('./lib/Safety');

const LOG_SIZE = 60;

class AlarmApp extends Homey.App {

  async onInit() {
    this.logLines = this.homey.settings.get('log') || [];
    this.config = merge(this.homey.settings.get('config'));
    this.disabled = this.homey.settings.get('disabled') || {}; // deviceId -> { home, away }
    this.burglarSiren = false;
    this.sirensOn = false;

    const trig = id => this.homey.flow.getTriggerCard(id);
    this.triggers = {
      armed: trig('alarm_armed'),
      disarmed: trig('alarm_disarmed'),
      modeChanged: trig('mode_changed'),
      exitDelay: trig('exit_delay_started'),
      entryDelay: trig('entry_delay_started'),
      alarm: trig('alarm_triggered'),
      snapshot: trig('snapshot_taken'),
      notification: trig('notification_sent'),
      alarmStopped: trig('alarm_stopped'),
      unconfirmed: trig('unconfirmed_activity'),
      armingBlocked: trig('arming_blocked'),
      wrongCode: trig('wrong_code'),
      panic: trig('panic'),
      sensorOffline: trig('sensor_offline'),
      sensorOnline: trig('sensor_online'),
      privacy: trig('privacy_changed'),
      safetyStarted: trig('safety_started'),
      safetyCleared: trig('safety_cleared'),
    };

    this.api = await HomeyAPI.createAppAPI({ homey: this.homey });
    this.notifier = new Notifier(this);
    await this.notifier.init();
    this.engine = new AlarmEngine(this);
    this.privacy = new Privacy(this);
    this.watcher = new SensorWatcher(this);
    this.safety = new SafetyMonitor(this);
    this.registerFlowCards();
    this.registerWatcherEvents();

    this.homey.settings.on('set', key => {
      if (key !== 'config') return;
      this.config = merge(this.homey.settings.get('config'));
      this.watcher.sync().catch(this.error);
      this.privacy.sync(this.engine.state).catch(this.error);
      this.applySirens().catch(this.error);
    });

    await this.startWatcher();
    await this.engine.restore();
    this.privacy.sync(this.engine.state).catch(this.error); // venter til UniFi-appen har startet
    this.burglarSiren = this.engine.state.phase === 'alarm';
    this.sirensOn = this.burglarSiren;
    this.onSafetyChanged();
    this.log('Hjemmealarm startet');
  }

  // Web API-et kan være utilgjengelig rett etter oppstart av Homey – prøv igjen.
  async startWatcher(attempt = 1) {
    try {
      await this.watcher.start();
    } catch (err) {
      this.error(`Kunne ikke starte sensorovervåking (forsøk ${attempt}):`, err.message || err);
      this.homey.setTimeout(() => this.startWatcher(attempt + 1), Math.min(60, attempt * 10) * 1000);
    }
  }

  t(key, vars = {}) {
    let s = this.homey.__(key) || key;
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v == null ? '' : v);
    return s.replace(/\s+\(\)/g, '').trim();
  }

  addLog(msg) {
    this.logLines = [{ t: Date.now(), msg }, ...this.logLines].slice(0, LOG_SIZE);
    this.homey.settings.set('log', this.logLines);
    this.log(msg);
  }

  notify(category, text) {
    return this.notifier.notify(category, text).catch(err => this.error('Varsel:', err));
  }

  takeSnapshot() {
    return this.notifier.takeSnapshot();
  }

  // ---------- Flow ----------

  registerFlowCards() {
    const action = id => this.homey.flow.getActionCard(id);
    const ctxFlow = { user: 'Flow', source: 'Flow' };

    action('set_mode').registerRunListener(({ mode }) => this.engine.setMode(mode, ctxFlow));
    action('keypad_code').registerRunListener(async ({ code, button, source }) => {
      const res = await this.engine.handleCode(code, button, { source: source || 'Flow' });
      if (!res || res.ok === false) {
        if (res && res.reason === 'ignored') return true;
        throw new Error(this.t(`error.${res ? res.reason : 'wrong_code'}`));
      }
      return true;
    });
    action('trigger_alarm').registerRunListener(({ reason }) =>
      this.engine.triggerAlarm({ id: null, name: reason || 'Flow', zone: '' }, 'manual'));
    action('stop_alarm').registerRunListener(() => this.engine.stopAlarm());
    action('safety_acknowledge').registerRunListener(({ type }) => { this.safety.acknowledge(type, 'Flow'); return true; });
    const sensorArg = query => this.sensorAutocomplete(query);
    action('sensor_disable').registerRunListener(({ sensor, mode }) => this.setSensorDisabled(sensor.id, mode, true))
      .registerArgumentAutocompleteListener('sensor', sensorArg);
    action('sensor_enable').registerRunListener(({ sensor, mode }) => this.setSensorDisabled(sensor.id, mode, false))
      .registerArgumentAutocompleteListener('sensor', sensorArg);
    const sameType = (args, state) => args.type === 'any' || args.type === state.type;
    this.triggers.safetyStarted.registerRunListener(sameType);
    this.triggers.safetyCleared.registerRunListener(sameType);
    this.homey.flow.getConditionCard('safety_active').registerRunListener(({ type }) =>
      (type === 'any' ? SAFETY_TYPES : [type]).some(t => this.safety.core.active(t)));

    action('keypad_chime').registerRunListener(({ device, chime, volume }) => device.playChime(chime, Number(volume)));
    action('keypad_siren').registerRunListener(({ device, kind }) => device.showAlarm(kind, true));
    action('keypad_refresh').registerRunListener(({ device }) => device.showState(this.engine.state));

    this.triggers.privacy
      .registerRunListener((args, state) => Privacy.matches(args, state))
      .registerArgumentAutocompleteListener('camera', query => this.privacy.autocomplete(query));

    this.homey.flow.getConditionCard('mode_is').registerRunListener(({ mode }) => this.engine.state.mode === mode);
    this.homey.flow.getConditionCard('alarm_active').registerRunListener(() => this.engine.state.phase === 'alarm');
    this.homey.flow.getConditionCard('countdown_active')
      .registerRunListener(() => ['exit_delay', 'entry_delay'].includes(this.engine.state.phase));
  }

  registerWatcherEvents() {
    const w = this.watcher;
    w.on('activity', ev => this.engine.onActivity(ev).catch(this.error));
    w.on('clear', ev => this.engine.onClear(ev));
    w.on('offline_long', async ev => {
      const text = this.t('notify.offline', { sensor: ev.name, zone: ev.zone, minutes: ev.minutes });
      this.addLog(text);
      await this.notify('offline', text);
      await this.triggers.sensorOffline.trigger({ sensor: ev.name, zone: ev.zone || '' }).catch(this.error);
    });
    w.on('online', async ev => {
      if (ev.minutes >= 1) this.addLog(this.t('log.online', { sensor: ev.name, minutes: ev.minutes }));
      if (!ev.notified) return;
      await this.notify('offline', this.t('notify.online', { sensor: ev.name, minutes: ev.minutes }));
      await this.triggers.sensorOnline.trigger({ sensor: ev.name, zone: ev.zone || '' }).catch(this.error);
    });
    w.on('tamper', async ev => {
      const text = this.t('notify.tamper', { sensor: ev.name, zone: ev.zone });
      this.addLog(text);
      await this.notify('warnings', text);
    });
    w.on('battery', async ev => {
      const text = this.t('notify.battery', { sensor: ev.name, level: ev.level == null ? '' : `${ev.level} %` });
      this.addLog(text);
      await this.notify('battery', text);
    });
  }

  // ---------- Enheter i denne appen ----------

  driverDevices(driverId) {
    try {
      return this.homey.drivers.getDriver(driverId).getDevices();
    } catch (e) {
      return [];
    }
  }

  keypads() {
    return [...this.driverDevices('ring-keypad'), ...this.driverDevices('ring-keypad-v1')];
  }

  updateKeypads(state) {
    // Brann som ikke er kvittert, blir stående på tastaturet til den er over
    if (state.phase !== 'alarm' && this.safety && this.safety.core.sounding('fire')) return this.keypadsAlarm('smoke');
    for (const k of this.keypads()) k.showState(state).catch(this.error);
  }

  keypadsExitDelay(seconds) {
    for (const k of this.keypads()) k.showExitDelay(seconds).catch(this.error);
  }

  keypadsEntryDelay(seconds) {
    for (const k of this.keypads()) k.showEntryDelay(seconds).catch(this.error);
  }

  keypadsAlarm(kind) {
    for (const k of this.keypads()) k.showAlarm(kind).catch(this.error);
  }

  keypadsRejected() {
    for (const k of this.keypads()) k.showRejected().catch(this.error);
  }

  onStateChanged() {
    const s = this.engine.status();
    for (const d of this.driverDevices('panel')) d.update(s).catch(this.error);
    if (this.privacy) this.privacy.sync(this.engine.state).catch(this.error);
  }

  // Fra innstillingssiden: sett personvern på/av for alle valgte kameraer nå
  async testPrivacy(enabled) {
    const ids = Object.keys(this.config.privacy.cameras || {});
    if (!ids.length) throw new Error(this.t('error.no_privacy_cameras'));
    const results = [];
    for (const id of ids) results.push(await this.privacy.set(id, enabled));
    // Sett tilbake til det alarmen tilsier etter et minutt
    if (this.privacyTestTimer) this.homey.clearTimeout(this.privacyTestTimer);
    this.privacyTestTimer = this.homey.setTimeout(() => {
      this.privacyTestTimer = null;
      this.privacy.sync(this.engine.state, { force: true }).catch(this.error);
    }, 60 * 1000);
    return results;
  }

  // ---------- Brann/vann og sensorer deaktivert fra Flow ----------

  onSafetyChanged() {
    const s = this.safety.status();
    for (const type of SAFETY_TYPES) {
      for (const d of this.driverDevices(`${type}-alarm`)) d.update(s[type]).catch(this.error);
    }
  }

  // Sirenene går når innbruddsalarmen går, eller ved brann/vann som ikke er kvittert
  setSirens(on) {
    this.burglarSiren = Boolean(on);
    return this.applySirens();
  }

  isDisabled(id, key) {
    return Boolean(this.disabled[id] && this.disabled[id][key]);
  }

  disabledIds(key) {
    return Object.keys(this.disabled).filter(id => this.config.sensors[id] && this.config.sensors[id][key] && this.disabled[id][key]);
  }

  disabledList() {
    return Object.keys(this.disabled).filter(id => this.config.sensors[id]).map(id => {
      const w = this.watcher.watched.get(id);
      return { id, name: w ? w.name : id, home: Boolean(this.disabled[id].home), away: Boolean(this.disabled[id].away) };
    }).filter(d => d.home || d.away);
  }

  // mode: 'home' | 'away' | 'both'. Varer til sensoren aktiveres igjen, også etter omstart.
  async setSensorDisabled(id, mode, off) {
    if (!id || !this.config.sensors[id]) throw new Error(this.t('error.unknown_sensor'));
    const keys = mode === 'both' ? ['home', 'away'] : [mode === 'away' ? 'away' : 'home'];
    const cur = { home: false, away: false, ...(this.disabled[id] || {}) };
    for (const k of keys) cur[k] = Boolean(off);
    if (cur.home || cur.away) this.disabled[id] = cur; else delete this.disabled[id];
    this.homey.settings.set('disabled', this.disabled);
    const w = this.watcher.watched.get(id);
    const modes = keys.map(k => this.t(`mode.${k === 'away' ? 'armed' : 'partially_armed'}`)).join(' + ');
    this.addLog(this.t(off ? 'log.sensor_disabled' : 'log.sensor_enabled', { sensor: w ? w.name : id, mode: modes }));
    if (!off) this.engine.onSensorEnabled(id);
    this.onStateChanged();
    return true;
  }

  sensorAutocomplete(query) {
    const q = String(query || '').toLowerCase();
    return Object.keys(this.config.sensors).map(id => {
      const w = this.watcher.watched.get(id);
      return { id, name: w ? w.name : id, description: w ? w.zone : '' };
    }).filter(s => !q || `${s.name} ${s.description}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'no'));
  }

  async applySirens() {
    const on = this.burglarSiren || this.safety.sirenWanted();
    if (on === this.sirensOn) return;
    this.sirensOn = on;
    const ids = this.config.sirens || [];
    await Promise.allSettled(ids.map(deviceId =>
      this.api.devices.setCapabilityValue({ deviceId, capabilityId: 'onoff', value: on })
        .catch(err => this.error(`Sirene ${deviceId}:`, err.message || err))));
  }

  // ---------- API for innstillingssiden ----------

  async getStatus() {
    return {
      ...this.engine.status(),
      sensors: this.watcher.snapshot(),
      log: this.logLines,
      privacy: this.privacy.status(),
      safety: this.safety.status(),
      keypads: this.keypads().map(k => ({ name: k.getName(), available: k.getAvailable() })),
      now: Date.now(),
    };
  }

  async listDevices() {
    const [devices, zones] = await Promise.all([this.api.devices.getDevices(), this.api.zones.getZones()]);
    const own = `homey:app:${this.homey.manifest.id}`;
    const list = Object.values(devices)
      .filter(d => !String(d.driverId || '').startsWith(own) && !String(d.driverUri || '').startsWith(own))
      .map(d => {
        const caps = d.capabilities || [];
        const driver = `${d.driverUri || ''} ${d.driverId || ''}`;
        return {
          id: d.id,
          name: d.name,
          zone: (zones[d.zone] && zones[d.zone].name) || '',
          class: d.virtualClass || d.class,
          available: d.available !== false,
          triggers: triggerCaps(d),
          contact: caps.includes('alarm_contact'),
          camera: d.class === 'camera' || (d.images || []).length > 0,
          onoff: caps.includes('onoff'),
          // Aqara/Xiaomi-sensorer er kjent for å falle ut av Zigbee-nettet
          flaky: /xiaomi|aqara|lumi/i.test(driver),
          unifi: isUnifiCamera(d),
          safety: [...new Set(safetyCaps(d).map(c => c.type))],
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'no'));
    return {
      sensors: list.filter(d => d.triggers.length),
      cameras: list.filter(d => d.camera),
      privacy: list.filter(d => d.unifi),
      switches: list.filter(d => d.onoff && ['siren', 'socket', 'light', 'other', 'homealarm'].includes(d.class)),
      safety: list.filter(d => d.safety.length),
      valves: list.filter(d => d.onoff && ['valve', 'socket', 'other'].includes(d.class)),
    };
  }

}

module.exports = AlarmApp;
