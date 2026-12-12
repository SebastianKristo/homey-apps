'use strict';

// Romscener (1.3.0): lager Homey-stemninger (Moods) per sone med lys – «Maks lys», «Komfort», «Middag» og «TV-kveld».
// KI MSH viser stemningene som scenefliser i Rom-popupen. Finnes en stemning med samme navn i sonen, hoppes den over
// (overskriv: true bytter innstillingene). Lysstyrke 0–1, fargetemperatur 0 (kald) – 1 (varm).
const SCENER = [
  { name: 'Maks lys', dim: 1, temp: 0.35 },
  { name: 'Komfort', dim: 0.6, temp: 0.75 },
  { name: 'Middag', dim: 0.45, temp: 0.85 },
  { name: 'TV-kveld', dim: 0.15, temp: 0.95 },
];

const erLys = (d) => d && (d.class === 'light' || d.virtualClass === 'light') && Array.isArray(d.capabilities) && d.capabilities.includes('onoff');

class Scener {
  constructor(app) { this.app = app; }

  // Tilstand for én lampe i én scene – bare capabilities enheten har
  static tilstand(d, sc) {
    const c = d.capabilities || [], st = { onoff: true };
    if (c.includes('dim')) st.dim = sc.dim;
    if (c.includes('light_temperature')) st.light_temperature = sc.temp;
    if (c.includes('light_mode') && c.includes('light_temperature')) st.light_mode = 'temperature';
    return st;
  }

  async lag({ overskriv = false } = {}) {
    const api = this.app.api;
    const [devs, zones, moods] = await Promise.all([api.devices.getDevices(), api.zones.getZones(), api.moods.getMoods()]);
    const perSone = {};
    Object.values(devs).filter(erLys).forEach((d) => { (perSone[d.zone] = perSone[d.zone] || []).push(d); });
    const finnes = {};
    Object.values(moods || {}).forEach((m) => { finnes[m.zone + '|' + String(m.name).toLowerCase()] = m; });
    const res = { laget: 0, oppdatert: 0, hoppet: 0, rom: [] };
    for (const [zone, lys] of Object.entries(perSone)) {
      if (!zones[zone]) continue;
      let n = 0;
      for (const sc of SCENER) {
        const devices = {};
        lys.forEach((d) => { devices[d.id] = { state: Scener.tilstand(d, sc) }; });
        const old = finnes[zone + '|' + sc.name.toLowerCase()];
        try {
          if (old && !overskriv) { res.hoppet++; continue; }
          if (old) { await api.moods.updateMood({ id: old.id, mood: { name: sc.name, devices } }); res.oppdatert++; }
          else { await api.moods.createMood({ mood: { name: sc.name, zone, devices } }); res.laget++; }
          n++;
        } catch (e) { this.app.error('Romscene', zones[zone].name, sc.name, e.message || e); }
      }
      if (n) res.rom.push(zones[zone].name);
    }
    this.app.log('Romscener', JSON.stringify(res));
    return res;
  }
}

Scener.SCENER = SCENER;
module.exports = Scener;
