'use strict';

const Homey = require('homey');
const { HomeyAPI } = require('homey-api');
const { merge, minOf } = require('./lib/config');
const Night = require('./lib/Night');
const System = require('./lib/System');
const Opphold = require('./lib/Opphold');
const Arr = require('./lib/Arr');

class NattmodusApp extends Homey.App {

  async onInit() {
    this.config = merge(this.homey.settings.get('config'));
    this.triggers = {
      on: this.homey.flow.getTriggerCard('night_on'),
      off: this.homey.flow.getTriggerCard('night_off'),
    };
    this.api = await HomeyAPI.createAppAPI({ homey: this.homey });
    this.night = new Night(this);
    this.system = new System(this);
    this.opphold = new Opphold(this);
    this.arr = new Arr(this);
    this.registerFlowCards();

    this.homey.settings.on('set', (key) => {
      if (key === 'config') { this.config = merge(this.homey.settings.get('config')); this.arr.clear(); this.refresh(); }
    });

    this.night.start();
    this.system.start();
    this.opphold.start();
    this.log('Homey-tillegg startet');
  }

  registerFlowCards() {
    this.homey.flow.getConditionCard('is_night').registerRunListener(async () => this.night.state.on);
    this.homey.flow.getActionCard('set_night').registerRunListener(async ({ state }) => {
      const on = state === 'toggle' ? !this.night.state.on : state === 'on';
      await this.night.set(on, 'flow');
    });
    this.homey.flow.getActionCard('set_wake').registerRunListener(async ({ days, time }) => {
      if (minOf(time) == null) throw new Error(this.homey.__('error.time'));
      const c = merge(this.config);
      if (days !== 'weekend') c.auto_off.weekday = time;
      if (days !== 'weekday') c.auto_off.weekend = time;
      this.saveConfig(c);
    });
  }

  saveConfig(c) {
    this.config = merge(c);
    this.homey.settings.set('config', this.config);
    this.refresh();
    return this.config;
  }

  // Oppdaterer enhetene (nattmodus + system) etter enhver endring
  refresh() {
    const drv = (id) => { try { return this.homey.drivers.getDriver(id).getDevices(); } catch (e) { return []; } };
    for (const d of drv('nattmodus')) d.update(this.night.status()).catch(this.error);
    for (const d of drv('system')) d.update(this.system.data).catch(this.error);
  }

  // Nøklene til Sonarr/Radarr går aldri ut av Homey: bare om de er satt
  publicConfig(c = this.config) {
    const a = c.arr || {};
    return { ...c, arr: { sonarr_url: a.sonarr_url, radarr_url: a.radarr_url, sonarr_key: a.sonarr_key ? '••••' : '', radarr_key: a.radarr_key ? '••••' : '' } };
  }

  // '••••' fra innstillingssiden betyr «behold nøkkelen»
  saveConfigPatch(patch) {
    const c = merge({ ...this.config, ...(patch || {}) });
    for (const k of ['sonarr_key', 'radarr_key']) if (c.arr[k] === '••••') c.arr[k] = this.config.arr[k];
    return this.publicConfig(this.saveConfig(c));
  }

  getStatus() {
    const n = this.night.status();
    return { ...n, config: this.publicConfig(n.config || this.config), system: this.system.data };
  }

  async listZones() {
    const [zones, devices] = await Promise.all([this.api.zones.getZones(), this.api.devices.getDevices()]);
    return {
      zones: Object.values(zones).map((z) => ({ id: z.id, name: z.name, parent: z.parent || null })),
      lights: Object.values(devices).filter((d) => d && (d.class === 'light' || d.virtualClass === 'light'))
        .map((d) => ({ id: d.id, name: d.name, zone: d.zone })).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

}

module.exports = NattmodusApp;
