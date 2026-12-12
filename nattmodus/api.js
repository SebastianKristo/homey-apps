'use strict';

module.exports = {
  async getStatus({ homey }) { return homey.app.getStatus(); },
  async setNight({ homey, body }) {
    const b = body || {};
    const on = b.on === 'toggle' || b.toggle ? !homey.app.night.state.on : !!b.on;
    return homey.app.night.set(on, b.source || 'app');
  },
  async setConfig({ homey, body }) {
    return homey.app.saveConfigPatch((body && body.config) || {});
  },
  // Opphold i KI Hyttebesøk-form (KI MSH → Kalender → Hytta)
  async getOpphold({ homey }) { return homey.app.opphold.oversikt(); },
  async addPlan({ homey, body }) { return homey.app.opphold.addPlan(body || {}); },
  async removePlan({ homey, params }) { return homey.app.opphold.removePlan(params.id); },
  async removeNight({ homey, body }) { return homey.app.opphold.removeNight(String((body || {}).dato || ''), String((body || {}).person || '')); },
  // Sonarr/Radarr-kalenderen (KI MSH → Kalender → Framover)
  async getKalender({ homey, query }) { return homey.app.arr.kalender((query || {}).start, (query || {}).end); },
  async testArr({ homey, body }) { return homey.app.arr.test((body || {}).kind === 'radarr' ? 'radarr' : 'sonarr'); },
  // Privatmodus (1.3.0): { on } | { toggle: true }
  async setPrivat({ homey, body }) {
    const b = body || {};
    return homey.app.privat.set(b.toggle || b.on === 'toggle' ? !homey.app.privat.state.on : !!b.on, b.source || 'app');
  },
  async getKameraer({ homey }) { return { kameraer: await homey.app.privat.cameras(), valgt: (await homey.app.privat.valgte()).map((c) => c.id) }; },
  // Romscener (1.3.0): Homey-stemninger per rom med lys → scenefliser i KI MSH
  async lagScener({ homey, body }) { return homey.app.scener.lag({ overskriv: !!(body && body.overskriv) }); },
  async getZones({ homey }) { return homey.app.listZones(); },
  async getSystem({ homey }) { return homey.app.system.data; },
};
