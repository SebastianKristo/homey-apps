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
  // + iCal-kalenderne (1.4.0) under «ical»
  async getKalender({ homey, query }) {
    const q = query || {};
    const [v, ical] = await Promise.all([homey.app.arr.kalender(q.start, q.end), homey.app.ical.kalender(q.start, q.end).catch(() => [])]);
    return { ...v, ical };
  },
  async testIcal({ homey, body }) { return homey.app.ical.test(body || {}); },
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
  // Dieselprisen fra SSB på nytt (innstillingene)
  async oppdaterDiesel({ homey }) { await homey.app.lading.diesel.oppdater(true); return homey.app.lading.status().sammenligning; },
  async getSystem({ homey }) { return homey.app.system.data; },
  // Enhetsforbruk (1.5.0): kWh og kr per enhet, kategorier, kurser og huset; eldre måneder fra arkivet
  async getForbruk({ homey }) { return homey.app.forbruk.status(); },
  async getForbrukHistorikk({ homey, query }) { return homey.app.forbruk.historikk((query || {}).maned); },
  // Vannforbruk (1.6.0): hvor vannet gikk (dusj, toalett, kjøkken, maskiner …), hendelser, modellen og døgnarkivet
  async getVann({ homey }) { return homey.app.vann.status(); },
  async nullstillVann({ homey }) { return homey.app.vann.nullstill(); },
  // UniFi Protect (1.7.0): hendelser, miniatyrbilder og klipp rett fra Protect (lokal bruker; passordet blir på Homey)
  async getProtectHendelser({ homey, query }) { const q = query || {}; return homey.app.protect.hendelser({ kamera: q.kamera, timer: q.timer, antall: q.antall }); },
  async getProtectMiniatyr({ homey, query }) { return homey.app.protect.miniatyr((query || {}).id); },
  async getProtectKlipp({ homey, query }) { return homey.app.protect.klipp((query || {}).id); },
  async testProtect({ homey }) { return homey.app.protect.test(); },
};
