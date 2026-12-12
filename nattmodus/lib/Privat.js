'use strict';

// Privatmodus: innendørs UniFi Protect-kameraer slutter å ta opp (opptaksmodus «never») og forrige modus settes tilbake
// når den slås av. Felles for alle som bruker Homeyen (KI MSH-appen, flow, enheten), i motsetning til før, da KI MSH
// husket det per telefon.
//
// Kameraene: config.privat.kameraer (enhets-ID-er), tom = alle UniFi-kameraer som ikke står ute (navn/sone).
// Lagres i innstillingen «privat»: { on, siden, forrige: { <enhets-id>: modus } }.

const KEY = 'privat';
const UNIFI = /unifiprotect|ubnt/i;
const UTE = /ute|utend|hage|garden|outdoor|inngang|entr[eé]|front|bakgård|bakside|carport|garasje|innkjørsel|innkjorsel|driveway|gate|veranda|terrasse|balkong|platting|tak\b|fasade|port\b|dørklokke|ringeklokke|doorbell/i;

const appOf = (d) => { const m = /^homey:app:([^:]+)/.exec(String(d.driverId || d.driverUri || '')); return m ? m[1] : String(d.ownerUri || '').replace(/^homey:app:/, ''); };

class Privat {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    this.state = this.load();
  }

  load() {
    const s = this.homey.settings.get(KEY) || {};
    return { on: !!s.on, siden: s.siden || null, forrige: s.forrige || {} };
  }

  save() { this.homey.settings.set(KEY, this.state); }

  // Kandidatene: UniFi-kameraer (med bilde eller klassen camera/doorbell)
  async cameras() {
    const [devices, zones] = await Promise.all([this.app.api.devices.getDevices(), this.app.api.zones.getZones()]);
    const all = Object.values(devices).filter((d) => d && UNIFI.test(appOf(d)) && (d.class === 'camera' || d.class === 'doorbell' || Object.keys(d.images || {}).length || /camera|doorbell/i.test(String(d.driverId || ''))));
    const zn = (d) => ((zones[d.zone] || {}).name || '');
    return all.map((d) => ({ id: d.id, name: d.name, zone: zn(d), ute: UTE.test(`${d.name} ${zn(d)}`), mode: d.capabilitiesObj && d.capabilitiesObj.camera_recording_mode ? d.capabilitiesObj.camera_recording_mode.value : null, app: appOf(d) }));
  }

  async valgte() {
    const valg = ((this.app.config && this.app.config.privat) || {}).kameraer || [];
    const L = await this.cameras();
    return valg.length ? L.filter((c) => valg.includes(c.id)) : L.filter((c) => !c.ute);
  }

  async set(on, source) {
    const L = await this.valgte();
    let feil = 0;
    for (const c of L) {
      if (on && !this.state.forrige[c.id]) this.state.forrige[c.id] = c.mode && c.mode !== 'never' ? c.mode : 'always';
      const mode = on ? 'never' : this.state.forrige[c.id] || 'always';
      try {
        await this.app.api.flow.runFlowCardAction({ uri: `homey:app:${c.app}`, id: 'ufv_set_recording_mode', args: { device: { id: c.id, name: c.name }, recording_mode: mode } });
      } catch (e) {
        try { await this.app.api.flow.runFlowCardAction({ uri: `homey:app:${c.app}`, id: `homey:app:${c.app}:ufv_set_recording_mode`, args: { device: { id: c.id, name: c.name }, recording_mode: mode } }); } catch (e2) { feil++; this.app.error('privat', c.name, e2.message || e2); }
      }
      if (!on) delete this.state.forrige[c.id];
    }
    const endret = this.state.on !== !!on;
    this.state.on = !!on;
    if (endret) this.state.siden = new Date().toISOString();
    this.save();
    if (endret && this.app.onPrivat) await this.app.onPrivat(!!on, source || 'app');
    return { ...this.status(), kameraer: L.map((c) => ({ id: c.id, name: c.name })), feil };
  }

  status() { return { on: this.state.on, siden: this.state.siden, kameraer: Object.keys(this.state.forrige) }; }

}

module.exports = Privat;
