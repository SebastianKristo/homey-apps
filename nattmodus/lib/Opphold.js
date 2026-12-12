'use strict';

// Opphold: hvem som sover her hver natt, fra Homey-brukernes tilstedeværelse.
//
// Hver 10. minutt mellom 22 og 05 (Homeys tidssone) legges brukerne som er hjemme inn på natten («natten til» = datoen
// kvelden før). Til sammen gir nettene oppholdene: sammenhengende netter per person. I tillegg huskes når hver bruker
// sist kom hjem («her nå … siden»), og planlagte opphold kan legges inn for hånd (innstillingene eller API-et).
//
// Lagres i appens innstillinger under «opphold»: { netter: { 'ÅÅÅÅ-MM-DD': [navn] }, her: { navn: iso }, plan: [...] }.
// oversikt() gir samme form som KI Hyttebesøk-sensoren (attributtene til sensor.<sted>_oversikt), som KI MSH leser.

const KEY = 'opphold';
const DAY = 86400000;
const MAX_NETTER = 800; // ca. to år

const isoDate = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => isoDate(new Date(Date.parse(s + 'T12:00:00Z') + n * DAY));
const diffDays = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DAY);

class Opphold {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    this.data = this.load();
    this.users = [];
    this.navn = '';
  }

  load() {
    const d = this.homey.settings.get(KEY) || {};
    return { netter: d.netter || {}, her: d.her || {}, plan: Array.isArray(d.plan) ? d.plan : [], varslet: Array.isArray(d.varslet) ? d.varslet : [] };
  }

  save() {
    const keys = Object.keys(this.data.netter).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_NETTER))) delete this.data.netter[k];
    this.homey.settings.set(KEY, this.data);
    if (this.app.refresh) this.app.refresh();
  }

  // Dato og time i Homeys tidssone
  local(now = new Date()) {
    let tz = 'Europe/Oslo';
    try { tz = this.homey.clock.getTimezone() || tz; } catch (e) { /* */ }
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
  }

  start() {
    this.tick().catch(this.app.error);
    this.timer = this.homey.setInterval(() => this.tick().catch(this.app.error), 10 * 60000);
    this.homey.settings.on('set', (key) => { if (key === KEY) this.data = this.load(); });
  }

  async tick() {
    if (this.app.config && this.app.config.opphold && this.app.config.opphold.enabled === false) return;
    const api = this.app.api;
    try {
      const info = await api.system.getInfo();
      this.navn = (info && (info.homeyName || info.hostname)) || this.navn;
    } catch (e) { /* */ }
    const list = Object.values(await api.users.getUsers());
    this.users = list.filter((u) => u && u.enabled !== false && u.present !== undefined)
      .map((u) => ({ id: u.id, name: u.name, present: u.present === true }));
    const now = new Date();
    this.update(this.users, now);
    // Flow (1.2.0): nye netter og planlagte opphold som starter i dag
    const ev = { netter: this.nye || [], planer: this.planStarts(this.local(now).date) };
    this.nye = [];
    if (this.app.oppholdEvents) await this.app.oppholdEvents(ev);
  }

  // Netter på rad for en person, bakover fra natten (inkludert)
  streak(person, natt) {
    let n = 0, d = natt;
    while ((this.data.netter[d] || []).includes(person)) { n++; d = addDays(d, -1); }
    return n;
  }

  // Planlagte opphold som starter i dag og ikke er varslet før (markeres som varslet)
  planStarts(date) {
    const L = this.data.plan.filter((p) => p.start === date && !this.data.varslet.includes(p.id));
    if (!L.length) return [];
    this.data.varslet = [...this.data.varslet, ...L.map((p) => p.id)].slice(-100);
    this.save();
    return L.map((p) => ({ person: p.person, netter: Math.max(1, diffDays(p.start, p.slutt)), slutt: p.slutt }));
  }

  isHere(person) { return !!this.data.her[person]; }

  // Kort status for Opphold-enheten
  status(now = new Date()) {
    const o = this.oversikt(now);
    const k = o.kommende.find((p) => p.start >= this.local(now).date) || o.kommende[0];
    const dm = (s) => `${Number(s.slice(8, 10))}.${Number(s.slice(5, 7))}.`;
    return {
      her: o.her_naa.length,
      hvem: o.her_naa.map((x) => x.navn).join(', ') || '–',
      netter: o.netter_i_aar,
      besok: o.besok_i_aar,
      neste: k ? `${k.person} ${dm(k.start)}–${dm(k.slutt)}` : '–',
    };
  }

  // Egen metode, så den kan testes uten Homey
  update(users, now) {
    const { date, hour } = this.local(now);
    let endret = false;
    // her: når kom hver bruker hjem
    for (const u of users) {
      if (u.present && !this.data.her[u.name]) { this.data.her[u.name] = now.toISOString(); endret = true; }
      if (!u.present && this.data.her[u.name]) { delete this.data.her[u.name]; endret = true; }
    }
    // natten: 22–05 → natten til (kvelden før når klokka er over midnatt)
    if (hour >= 22 || hour < 5) {
      const natt = hour < 5 ? addDays(date, -1) : date;
      const har = new Set(this.data.netter[natt] || []);
      for (const u of users) if (u.present && !har.has(u.name)) { har.add(u.name); endret = true; (this.nye = this.nye || []).push({ person: u.name, natt }); }
      if (har.size) this.data.netter[natt] = [...har].sort();
    }
    if (endret) this.save();
    return endret;
  }

  // Planlagte opphold (kommende): { person, start, slutt } (ÅÅÅÅ-MM-DD)
  addPlan(p) {
    const start = String((p && p.start) || '').slice(0, 10), slutt = String((p && (p.slutt || p.end)) || start).slice(0, 10);
    if (!p || !p.person || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(slutt) || slutt < start) throw new Error(this.homey.__('error.plan'));
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this.data.plan.push({ id, person: String(p.person).slice(0, 60), start, slutt });
    this.data.plan.sort((a, b) => a.start.localeCompare(b.start));
    this.save();
    return this.oversikt();
  }

  removePlan(id) {
    this.data.plan = this.data.plan.filter((p) => p.id !== id);
    this.save();
    return this.oversikt();
  }

  // Slett en natt for én person (feilregistrering)
  removeNight(dato, person) {
    const l = (this.data.netter[dato] || []).filter((n) => n !== person);
    if (l.length) this.data.netter[dato] = l; else delete this.data.netter[dato];
    this.save();
    return this.oversikt();
  }

  // Sammenhengende netter per person → opphold { person, start, slutt, netter } (slutt = morgenen etter siste natt)
  stays() {
    const per = {};
    for (const [d, navn] of Object.entries(this.data.netter)) for (const n of navn) (per[n] = per[n] || []).push(d);
    const out = [];
    for (const [person, dager] of Object.entries(per)) {
      dager.sort();
      let s = dager[0], prev = dager[0];
      for (const d of dager.slice(1).concat([null])) {
        if (d && diffDays(prev, d) === 1) { prev = d; continue; }
        out.push({ person, start: s, slutt: addDays(prev, 1), netter: diffDays(s, prev) + 1 });
        s = d; prev = d;
      }
    }
    return out.sort((a, b) => b.start.localeCompare(a.start));
  }

  oversikt(now = new Date()) {
    const cfg = (this.app.config && this.app.config.opphold) || {};
    const { date } = this.local(now);
    const yr = date.slice(0, 4);
    const opphold = this.stays();
    const iAar = opphold.filter((o) => o.start.slice(0, 4) === yr);
    const her = Object.entries(this.data.her).map(([navn, siden]) => ({ navn, siden }));
    const navn = new Set([...this.users.map((u) => u.name), ...opphold.map((o) => o.person)]);
    return {
      integrasjon: 'ki_hyttebesok',
      ki_type: 'oversikt',
      sted: cfg.sted || this.navn || 'Homey',
      rolle: cfg.rolle || '',
      opphold: opphold.slice(0, 200),
      kommende: this.data.plan.filter((p) => p.slutt >= date).map((p) => ({ ...p, netter: Math.max(1, diffDays(p.start, p.slutt)) })),
      her_naa: her,
      netter_i_aar: iAar.reduce((s, o) => s + o.netter, 0),
      besok_i_aar: iAar.length,
      personer: [...navn].sort().map((n) => ({ navn: n, her: !!this.data.her[n] })),
      oppdatert: now.toISOString(),
    };
  }

}

module.exports = Opphold;
