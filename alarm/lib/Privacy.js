'use strict';

const { modeKey } = require('./config');

const UNIFI_URI = 'homey:app:com.ubnt.unifiprotect';
const START_DELAY_MS = 30 * 1000; // UniFi Protect-appen trenger litt tid etter at Homey har startet
const RETRY_MS = 60 * 1000;
const MAX_RETRIES = 5;

function isUnifiCamera(d) {
  const drv = `${d.driverUri || ''} ${d.driverId || ''}`;
  return drv.includes('com.ubnt.unifiprotect') && /protect(camera|doorbell)/.test(drv);
}

/**
 * Personvernmodus på UniFi Protect-kamera: svart bilde når alarmen er av, vanlig bilde når den er på.
 *
 * UniFi Protect-appen for Homey har ingen kapabilitet for dette, bare action-kortet
 * «Sett kameravisning til svart [av/på]». Apper får ikke kjøre andre apper sine kort
 * (krever rettigheten homey.flow), så det gjøres på en av to måter:
 *  - med en API-nøkkel brukeren har laget i Homey (med Flow-tilgang) kjører vi kortet selv
 *  - ellers utløses vårt eget Når-kort «[kamera] skal vise [svart/vanlig bilde]», og brukeren
 *    lager Flows som kjører UniFi-kortet
 */
class Privacy {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    this.applied = new Map(); // deviceId -> true (svart) / false (vanlig bilde), slik vi sist satte det
    this.queue = Promise.resolve();
    this.startedAt = Date.now();
    this.startTimer = null;
    this.retryTimer = null;
    this.retries = 0;
    this.warned = new Set(); // kameraer vi alt har varslet om for denne endringen
    this.lastKey = null;
    this.keyApi = null;
  }

  get apiKey() { return String(this.app.config.privacy.apiKey || '').trim(); }

  async getKeyApi() {
    const key = this.apiKey;
    if (this.keyApi && this.keyApi.key === key) return this.keyApi.api;
    // Samme oppsett som HomeyAPI.createAppAPI, men med brukerens API-nøkkel i stedet for appens token
    const HomeyAPIV3Local = require('homey-api/lib/HomeyAPI/HomeyAPIV3Local');
    const api = new HomeyAPIV3Local({
      token: key,
      baseUrl: await this.homey.api.getLocalUrl(),
      strategy: [],
      properties: { id: await this.homey.cloud.getHomeyId(), softwareVersion: this.homey.version },
      debug() {},
    });
    this.keyApi = { key, api };
    return api;
  }

  get cameras() { return this.app.config.privacy.cameras || {}; }

  // true = personvern på (svart bilde), false = av, null = kameraet styres ikke
  wanted(id, state) {
    const c = this.cameras[id];
    if (!c) return null;
    if (state.phase === 'alarm') return false; // ved alarm skal alle kameraer filme
    const key = modeKey(state.mode);
    if (!key) return true;
    return !c[key];
  }

  // Kalles ved hver endring i alarmen og i oppsettet. Endringer kjøres én om gangen.
  sync(state, { force = false } = {}) {
    const wait = START_DELAY_MS - (Date.now() - this.startedAt);
    if (wait > 0 && !force) {
      if (!this.startTimer) {
        this.startTimer = this.homey.setTimeout(() => {
          this.startTimer = null;
          this.sync(this.app.engine.state);
        }, wait);
      }
      return Promise.resolve([]);
    }
    const run = this.queue.then(() => this.run(state, force));
    this.queue = run.catch(err => this.app.error('Personvern:', err));
    return run;
  }

  async run(state, force) {
    if (this.apiKey !== this.lastKey) { // ny eller fjernet nøkkel: sett alt på nytt
      this.lastKey = this.apiKey;
      this.applied.clear();
      this.retries = 0;
    }
    const results = [];
    for (const id of Object.keys(this.cameras)) {
      const want = this.wanted(id, state);
      if (want === null) continue;
      if (!force && this.applied.get(id) === want) continue;
      results.push(await this.set(id, want));
    }
    if (results.some(r => !r.ok)) this.scheduleRetry();
    else if (results.length) {
      this.retries = 0;
      this.warned.clear();
    }
    return results;
  }

  scheduleRetry() {
    if (this.retryTimer || this.retries >= MAX_RETRIES) return;
    this.retries += 1;
    this.retryTimer = this.homey.setTimeout(() => {
      this.retryTimer = null;
      this.sync(this.app.engine.state);
    }, RETRY_MS);
  }

  async set(id, enabled) {
    let name = id;
    try {
      const d = await this.app.api.devices.getDevice({ id });
      name = d.name;
      await this.app.triggers.privacy.trigger({ camera: name, privacy: enabled }, { id, enabled }).catch(this.app.error);
      const via = this.apiKey ? 'key' : 'flow';
      if (via === 'key') {
        const drv = `${d.driverUri || ''} ${d.driverId || ''}`;
        const card = /doorbell/.test(drv) ? 'ufv_set_device_doorbell_blackout' : 'ufv_set_device_camera_blackout';
        await this.runCard(card, { device: { id, name: d.name }, enabled });
      }
      this.applied.set(id, enabled);
      this.warned.delete(id);
      this.app.addLog(this.app.t(enabled ? 'log.privacy_on' : 'log.privacy_off', { camera: name })
        + (via === 'flow' ? ` (${this.app.t('log.privacy_via_flow')})` : ''));
      return { id, name, ok: true, enabled, via };
    } catch (err) {
      let error = err.message || String(err);
      if (/scope/i.test(error)) error = this.app.t('error.privacy_scope');
      else if (/token|unauthori[sz]ed|401/i.test(error)) error = this.app.t('error.privacy_key');
      this.applied.delete(id);
      this.app.error(`Personvern ${name} → ${enabled}:`, error);
      if (!this.warned.has(id)) {
        this.warned.add(id);
        this.app.addLog(this.app.t('log.privacy_failed', { camera: name, error }));
        // Viktigst: et kamera som står svart mens alarmen er på
        if (!enabled) await this.app.notify('warnings', this.app.t('notify.privacy_failed', { camera: name }));
      }
      return { id, name, ok: false, enabled, error };
    }
  }

  // Nyere Homey bruker kort-ID med uri-prefiks, eldre uten
  async runCard(id, args) {
    const api = await this.getKeyApi();
    try {
      await api.flow.runFlowCardAction({ uri: UNIFI_URI, id: `${UNIFI_URI}:${id}`, args });
    } catch (first) {
      try {
        await api.flow.runFlowCardAction({ uri: UNIFI_URI, id, args });
      } catch (second) {
        throw /not.?found/i.test(first.message || '') ? second : first;
      }
    }
  }

  // Når-kortet: autocomplete med kameraene som er valgt i innstillingene
  async autocomplete(query) {
    const q = String(query || '').toLowerCase();
    const out = [];
    for (const id of Object.keys(this.cameras)) {
      const d = await this.app.api.devices.getDevice({ id }).catch(() => null);
      if (d && d.name.toLowerCase().includes(q)) out.push({ id, name: d.name });
    }
    return out;
  }

  static matches(args, state) {
    return args.camera && args.camera.id === state.id && args.state === (state.enabled ? 'black' : 'normal');
  }

  status() {
    return Object.keys(this.cameras).map(id => ({ id, privacy: this.applied.has(id) ? this.applied.get(id) : null }));
  }

}

module.exports = { Privacy, isUnifiCamera };
