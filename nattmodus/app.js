'use strict';

const Homey = require('homey');
const { HomeyAPI } = require('homey-api');
const { merge, migrate, minOf } = require('./lib/config');
const Night = require('./lib/Night');
const System = require('./lib/System');
const Opphold = require('./lib/Opphold');
const Arr = require('./lib/Arr');
const Privat = require('./lib/Privat');
const Scener = require('./lib/Scener');
const soppel = require('./lib/soppel');
const Lading = require('./lib/Lading');
const Forbruk = require('./lib/Forbruk');
const Vann = require('./lib/Vann');
const Ical = require('./lib/Ical');
const Protect = require('./lib/Protect');

class NattmodusApp extends Homey.App {

  async onInit() {
    const raw = this.homey.settings.get('config');
    if (raw && !(raw.v >= 2)) this.homey.settings.set('config', migrate(raw));
    this.config = merge(this.homey.settings.get('config'));
    this.triggers = {
      on: this.homey.flow.getTriggerCard('night_on'),
      off: this.homey.flow.getTriggerCard('night_off'),
      natt: this.homey.flow.getTriggerCard('opphold_night'),
      plan: this.homey.flow.getTriggerCard('opphold_plan_start'),
      arr: this.homey.flow.getTriggerCard('arr_released'),
      privatOn: this.homey.flow.getTriggerCard('privat_on'),
      privatOff: this.homey.flow.getTriggerCard('privat_off'),
    };
    this.api = await HomeyAPI.createAppAPI({ homey: this.homey });
    this.night = new Night(this);
    this.system = new System(this);
    this.opphold = new Opphold(this);
    this.arr = new Arr(this);
    this.protect = new Protect(this);
    this.ical = new Ical(this);
    this.privat = new Privat(this);
    this.scener = new Scener(this);
    this.lading = new Lading(this);
    this.forbruk = new Forbruk(this);
    this.vann = new Vann(this);
    this.registerFlowCards();

    this.homey.settings.on('set', (key) => {
      if (key === 'config') { this.config = merge(this.homey.settings.get('config')); this.arr.clear(); this.refresh(); }
    });

    this.night.start();
    this.system.start();
    this.opphold.start();
    this.lading.start();
    this.forbruk.start();
    this.vann.start();
    // Sonarr/Radarr: ny episode/film → flow, og «neste» på Opphold-enheten (hvert 30. min)
    this.homey.setTimeout(() => this.checkArr(), 60000);
    this.homey.setInterval(() => this.checkArr(), 30 * 60000);
    this.log('Hustillegg startet');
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
    // Privatmodus (1.3.0)
    this.homey.flow.getConditionCard('is_private').registerRunListener(async () => this.privat.state.on);
    this.homey.flow.getActionCard('set_private').registerRunListener(async ({ state }) => {
      await this.privat.set(state === 'toggle' ? !this.privat.state.on : state === 'on', 'flow');
    });
    // Opphold (1.2.0)
    const dmy = (s) => { const m = String(s || '').match(/^(\d{2})-(\d{2})-(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : String(s || '').slice(0, 10); };
    this.homey.flow.getConditionCard('opphold_anyone').registerRunListener(async () => Object.keys(this.opphold.data.her).length > 0);
    const person = this.homey.flow.getConditionCard('opphold_person');
    person.registerRunListener(async ({ person: p }) => this.opphold.isHere(p && p.name));
    person.registerArgumentAutocompleteListener('person', async (q) => {
      const names = this.opphold.oversikt().personer.map((x) => x.navn);
      const s = String(q || '').toLowerCase();
      return names.filter((n) => n.toLowerCase().includes(s)).map((n) => ({ name: n }));
    });
    this.homey.flow.getActionCard('opphold_plan').registerRunListener(async ({ person: p, start, end }) => {
      this.opphold.addPlan({ person: p, start: dmy(start), slutt: dmy(end) });
    });
  }

  // Fra Opphold.tick(): nye netter og planlagte opphold som starter i dag → flow
  async oppholdEvents({ netter, planer }) {
    for (const n of netter) await this.triggers.natt.trigger({ person: n.person, nights: this.opphold.streak(n.person, n.natt) }).catch(this.error);
    for (const p of planer) await this.triggers.plan.trigger({ person: p.person, nights: p.netter, end: p.slutt }).catch(this.error);
    this.refresh();
  }

  async onPrivat(on, source) {
    await (on ? this.triggers.privatOn : this.triggers.privatOff).trigger({ source: this.homey.__('source.' + source) || source }).catch(this.error);
    this.refresh();
  }

  async checkArr() {
    try {
      const nye = await this.arr.released(new Date());
      for (const x of nye) await this.triggers.arr.trigger({ title: x.title, episode: x.episode, type: this.homey.__('arr.' + x.type), downloaded: !!x.downloaded }).catch(this.error);
      this.refresh();
    } catch (e) { this.error(e); }
  }

  oppholdStatus() {
    return { ...this.opphold.status(), arr: this.arr.next || '–' };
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
    if (this.privat) for (const d of drv('privatmodus')) d.update(this.privat.state).catch(this.error);
    if (this.opphold && this.arr) for (const d of drv('opphold')) d.update(this.oppholdStatus()).catch(this.error);
  }

  // Nøklene til Sonarr/Radarr går aldri ut av Homey: bare om de er satt
  publicConfig(c = this.config) {
    const a = c.arr || {};
    const vert = (u) => { try { return new URL(String(u).replace(/^webcals?:/i, 'https:')).hostname; } catch (e) { return ''; } };
    const pr = c.protect || {};
    return { ...c, protect: { vert: pr.vert || '', bruker: pr.bruker || '', passord: pr.passord ? '••••' : '' }, arr: { sonarr_url: a.sonarr_url, radarr_url: a.radarr_url, sonarr_key: a.sonarr_key ? '••••' : '', radarr_key: a.radarr_key ? '••••' : '' },
      // iCal-lenkene er hemmelige: bare vertsnavnet går ut
      kalendere: (c.kalendere || []).map((k) => ({ id: k.id, navn: k.navn, farge: k.farge, url: k.url ? '••••' : '', vert: vert(k.url) })) };
  }

  // '••••' fra innstillingssiden betyr «behold nøkkelen»
  saveConfigPatch(patch) {
    const c = merge({ ...this.config, ...(patch || {}) });
    for (const k of ['sonarr_key', 'radarr_key']) if (c.arr[k] === '••••') c.arr[k] = this.config.arr[k];
    if (c.protect.passord === '••••') c.protect.passord = (this.config.protect || {}).passord || '';
    if (this.protect && JSON.stringify(c.protect) !== JSON.stringify(this.config.protect || {})) this.protect.clear();
    const old = Object.fromEntries((this.config.kalendere || []).map((k) => [k.id, k.url]));
    c.kalendere = (c.kalendere || []).filter((k) => k && k.id).map((k) => ({ id: String(k.id), navn: String(k.navn || '').slice(0, 60), farge: String(k.farge || ''), url: k.url === '••••' ? old[k.id] || '' : String(k.url || '').trim() })).filter((k) => k.url);
    return this.publicConfig(this.saveConfig(c));
  }

  getStatus() {
    const n = this.night.status();
    return { ...n, config: this.publicConfig(n.config || this.config), system: this.system.data, privat: this.privat.status(), soppel: soppel.oversikt(this.config.soppel), protect: { klar: !!(this.protect && this.protect.klar()) }, lading: this.lading.status() };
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
