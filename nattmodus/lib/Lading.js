'use strict';

// Lading (1.3.0): hva elbil-ladingen koster og sparer. Hvert minutt leses laderen (Zaptec, Easee … – klassen evcharger)
// eller, uten lader, Tesla-bilens ladeeffekt. Energien ganges med strømprisen akkurat nå fra KI Energi (totalpris med
// nettleie, ellers spotpris), og summeres per ladeøkt, måned og år. Sparing = hva samme kjørelengde hadde kostet på diesel.
// Estimat for neste lading: (ladegrense − batteri) × batteristørrelse, fordelt på de billigste timene det neste døgnet.
//
// Lagres i innstillingen «lading»: { okt, forrige, maaned, aar, sist: { t, okt_kwh } }.

const Diesel = require('./Diesel');

const KEY = 'lading';
const MIN = 60000;
const TESLA = /^com\.tesla\.car$|tesla/i;
const LADER = /zaptec|easee|wallbox|goe|go-e|charge|ctek|garo|evcharger|lader/i;

const appOf = (d) => { const m = /^homey:app:([^:]+)/.exec(String(d.driverId || d.driverUri || '')); return m ? m[1] : String(d.ownerUri || '').replace(/^homey:app:/, ''); };
const cap = (d, c) => { const x = d && d.capabilitiesObj && d.capabilitiesObj[c]; return x ? x.value : null; };
const rund = (x, n = 2) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n);
const osloDel = (ms) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit' }).formatToParts(new Date(ms));
  const g = (t) => (p.find((x) => x.type === t) || {}).value;
  return { aar: g('year'), mnd: `${g('year')}-${g('month')}` };
};

const erLader = (d) => d && (d.class === 'evcharger' || d.virtualClass === 'evcharger' || 'evcharger_charging' in (d.capabilitiesObj || {})
  || (LADER.test(appOf(d)) && ('measure_power' in (d.capabilitiesObj || {}))));
const erBil = (d) => d && TESLA.test(appOf(d)) && ('measure_soc_level' in (d.capabilitiesObj || {}) || 'measure_charge_power' in (d.capabilitiesObj || {}));

// Ren matematikk (testbar): kost for kWh over de billigste timene. timer = [{ start: ms, pris: kr/kWh }]
function estimat(kwh, kw, timer) {
  if (!(kwh > 0)) return { kwh: 0, kr: 0, snitt: null, timer: [] };
  if (!timer || !timer.length) return { kwh: rund(kwh, 1), kr: null, snitt: null, timer: [] };
  const n = Math.max(1, Math.ceil(kwh / Math.max(1, kw)));
  const valgt = timer.slice().sort((a, b) => a.pris - b.pris).slice(0, n);
  let rest = kwh, kr = 0;
  for (const t of valgt) { const e = Math.min(rest, kw); kr += e * t.pris; rest -= e; }
  if (rest > 0) kr += rest * valgt[valgt.length - 1].pris;
  return { kwh: rund(kwh, 1), kr: rund(kr, 0), snitt: rund(kr / kwh, 2), timer: valgt.map((t) => new Date(t.start).toISOString()).sort() };
}

// Sparing mot diesel for en energimengde
function sparing(kwh, kr, c) {
  const mil = kwh / Math.max(0.1, Number(c.kwh_per_mil) || 1.8);
  const liter = mil * (Number(c.liter_per_mil) || 0.6);
  const diesel = liter * (Number(c.dieselpris) || 21);
  return { mil: rund(mil, 1), liter: rund(liter, 1), co2: rund(liter * 2.64, 1), diesel_kr: rund(diesel, 0), spart: kr == null ? null : rund(diesel - kr, 0) };
}

class Lading {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    const s = this.homey.settings.get(KEY) || {};
    this.d = { okt: s.okt || null, forrige: s.forrige || null, maaned: s.maaned || null, aar: s.aar || null, sist: s.sist || null };
    this.live = { lader: false, kw: 0, ladere: [], bil: null, soc: null, grense: null };
    this.pris = { t: 0, total: null, spot: null, timer: [] };
    this.diesel = new Diesel(app);
  }

  // Dieselbilen og prisen det sammenlignes med (1.4.0)
  ref() {
    const c = this.c, b = Diesel.bil(c), p = this.diesel.pris(c);
    return { ...c, liter_per_mil: b.liter_per_mil, dieselpris: p.pris, bil: b, dpris: p };
  }

  get c() { return (this.app.config && this.app.config.lading) || {}; }

  start() {
    this.homey.setTimeout(() => this.tick().catch(this.app.error), 20000);
    this.homey.setInterval(() => this.tick().catch(this.app.error), MIN);
    this.homey.setTimeout(() => this.diesel.oppdater().catch(() => {}), 30000);
    this.homey.setInterval(() => this.diesel.oppdater().catch(() => {}), 6 * 3600000);
  }

  // Strømpris fra KI Energi (totalpris med nettleie og avgifter); framover: spot × (1 + mva) + det samme påslaget
  async hentPris() {
    if (Date.now() - this.pris.t < 5 * MIN) return this.pris;
    try {
      const ke = this.homey.api.getApiApp('no.kristo.kienergi');
      const [s, p] = await Promise.all([ke.get('/status'), ke.get('/priser').catch(() => null)]);
      const total = s && s.pris && typeof s.pris.total === 'number' ? s.pris.total : null;
      const spot = s && s.pris && typeof s.pris.spot === 'number' ? s.pris.spot : null;
      const mva = p && typeof p.mva === 'number' ? p.mva : 0.25;
      const paa = total != null && spot != null ? total - spot : 0;
      const timer = ((p && p.timer) || []).map((t) => ({ start: Date.parse(t.start), pris: Number(t.spot_eks_mva) * (1 + mva) + paa })).filter((t) => isFinite(t.start) && isFinite(t.pris));
      const strompris = s && s.pris && typeof s.pris.strompris === 'number' ? s.pris.strompris : null;
      this.pris = { t: Date.now(), total: total != null ? total : spot, spot, strompris, norgespris_aktiv: !!(s && s.pris && s.pris.norgespris_aktiv), timer };
    } catch (e) {
      this.pris = { ...this.pris, t: Date.now() - 4 * MIN }; // prøv igjen om et minutt
    }
    return this.pris;
  }

  async tick() {
    const now = Date.now();
    const devs = Object.values(await this.app.api.devices.getDevices());
    const ladere = devs.filter(erLader), biler = devs.filter(erBil);
    let kw = 0, okt = null, lader = false, hjemme = false;
    for (const d of ladere) {
      const p = cap(d, 'measure_power'); if (p != null) kw += Number(p) / 1000;
      const s = cap(d, 'meter_power.current_session'); if (s != null) okt = (okt || 0) + Number(s);
      if (cap(d, 'evcharger_charging') === true || cap(d, 'evcharger_charging_state') === 'plugged_in_charging') lader = true;
    }
    if (lader || kw > 0.3) hjemme = true; // egen lader på denne Homeyen
    const bil = biler.find((d) => cap(d, 'measure_soc_level') != null) || biler[0] || null;
    if (!ladere.length && bil) {
      const p = cap(bil, 'measure_charge_power'); if (p != null) kw = Number(p);
      lader = cap(bil, 'charging_on') === true || /charging/i.test(String(cap(bil, 'charging_state') || ''));
    }
    if (kw > 0.3) lader = true;
    this.live = {
      lader, kw: rund(kw, 2),
      ladere: ladere.map((d) => ({ id: d.id, navn: d.name, app: appOf(d) })),
      bil: bil ? bil.name : null,
      soc: bil ? cap(bil, 'measure_soc_level') : null,
      grense: bil ? cap(bil, 'measure_charge_limit_soc') : null,
    };

    // Energi siden sist: øktmåleren når laderen har en, ellers effekt × tid
    const s = this.d.sist, dt = s ? Math.min(5 * MIN, now - s.t) : 0;
    let de = 0;
    if (okt != null && s && s.okt_kwh != null) de = okt >= s.okt_kwh ? okt - s.okt_kwh : okt;
    else if (s) de = kw * (dt / 3600000);
    if (!(de >= 0) || de > 50) de = 0;
    this.d.sist = { t: now, okt_kwh: okt };

    // Ladested (1.4.0): egen lader = hjemme (strømprisen fra KI Energi), ellers bilens effekt: over 22 kW = hurtiglader
    // (fast pris per kWh fra innstillingene), ellers annen lader (strømprisen).
    const sted = hjemme ? 'hjemme' : kw > 22 ? 'hurtig' : 'annet';
    this.live.sted = lader ? sted : null;
    const P = await this.hentPris();
    const enhet = sted === 'hurtig' ? Number(this.c.hurtigpris) || 4.5 : P.total;
    const kr = enhet != null ? de * enhet : null;
    if (de > 0.0005) {
      if (!this.d.okt) this.d.okt = { start: new Date(now).toISOString(), kwh: 0, kr: 0, uten_pris: 0, sist: now };
      const o = this.d.okt;
      o.kwh += de; if (kr != null) o.kr += kr; else o.uten_pris += de; o.sist = now;
      const { aar, mnd } = osloDel(now);
      if (!this.d.maaned || this.d.maaned.id !== mnd) this.d.maaned = { id: mnd, kwh: 0, kr: 0 };
      if (!this.d.aar || this.d.aar.id !== aar) this.d.aar = { id: aar, kwh: 0, kr: 0 };
      for (const x of [this.d.maaned, this.d.aar]) {
        x.kwh += de; if (kr != null) x.kr += kr;
        const st = (x.steder = x.steder || {})[sted] = (x.steder || {})[sted] || { kwh: 0, kr: 0 };
        st.kwh += de; if (kr != null) st.kr += kr;
      }
      o.sted = o.sted || sted;
    }
    // Økta er ferdig etter 15 min uten lading
    if (this.d.okt && !lader && now - this.d.okt.sist > 15 * MIN) {
      const o = this.d.okt;
      if (o.kwh > 0.05) this.d.forrige = { start: o.start, slutt: new Date(o.sist).toISOString(), kwh: rund(o.kwh, 2), kr: rund(o.kr, 2), snitt: o.kwh ? rund(o.kr / o.kwh, 2) : null, sted: o.sted || null };
      this.d.okt = null;
    }
    this.homey.settings.set(KEY, this.d);
  }

  status() {
    const c = this.c, L = this.live, P = this.pris, now = Date.now();
    const kap = Number(c.kapasitet) || 75, kw = Number(c.effekt) || 11;
    const trengs = L.soc != null ? Math.max(0, ((Number(L.grense) || Number(c.grense) || 80) - Number(L.soc)) / 100 * kap / 0.9) : null;
    const framover = (P.timer || []).filter((t) => t.start + 3600000 > now && t.start < now + 24 * 3600000);
    const est = trengs == null ? null : estimat(trengs, kw, framover);
    const M = this.d.maaned, A = this.d.aar, o = this.d.okt;
    const R = this.ref();
    const steder = (x) => Object.fromEntries(Object.entries((x && x.steder) || {}).map(([k, v]) => [k, { kwh: rund(v.kwh, 1), kr: rund(v.kr, 0), andel: x.kwh ? rund(v.kwh / x.kwh * 100, 0) : null }]));
    const sum = (x) => (x ? { id: x.id, kwh: rund(x.kwh, 1), kr: rund(x.kr, 0), ...sparing(x.kwh, x.kr, R), steder: steder(x) } : null);
    const kwhMil = Number(c.kwh_per_mil) || 1.8;
    const snitt = M && M.kwh > 1 ? M.kr / M.kwh : P.total;
    const hurtig = Number(c.hurtigpris) || 4.5, b = R.bil, dp = R.dpris.pris;
    // Elbil mot dieselbil: rekkevidde på full tank/fullt batteri, hva det koster å fylle/lade fullt, og per mil
    const sammenligning = {
      bil: b.navn, bil_id: b.id, liter_per_mil: b.liter_per_mil, tank: b.tank,
      dieselpris: dp, dieselpris_kilde: R.dpris.kilde, dieselpris_periode: R.dpris.periode, dieselpris_feil: R.dpris.feil || '',
      hurtigpris: hurtig, hjemmepris: rund(P.total, 2),
      rekkevidde: { elbil_mil: rund(kap / kwhMil, 0), diesel_mil: rund(b.tank / b.liter_per_mil, 0) },
      full: { elbil_hjemme_kr: P.total == null ? null : rund(kap * P.total, 0), elbil_hurtig_kr: rund(kap * hurtig, 0), diesel_kr: rund(b.tank * dp, 0) },
      per_mil: { hjemme: P.total == null ? null : rund(P.total * kwhMil, 2), hurtig: rund(hurtig * kwhMil, 2), snitt: snitt == null ? null : rund(snitt * kwhMil, 2), diesel: rund(b.liter_per_mil * dp, 2) },
      steder: steder(M),
    };
    return {
      lader: L.lader, kw: L.kw, sted: L.sted || null, ladere: L.ladere, bil: L.bil, soc: L.soc, grense: L.grense,
      pris_na: rund(P.total, 2),
      okt: o ? { start: o.start, kwh: rund(o.kwh, 2), kr: rund(o.kr, 2) } : null,
      forrige: this.d.forrige,
      estimat: est,
      maaned: sum(M), aar: sum(A),
      kost_per_mil_el: snitt == null ? null : rund(snitt * kwhMil, 2),
      kost_per_mil_diesel: rund(b.liter_per_mil * dp, 2),
      dieselpris: dp,
      sammenligning,
      ladepris: snitt == null ? null : rund(snitt, 2),
    };
  }
}

Lading.estimat = estimat;
Lading.sparing = sparing;
module.exports = Lading;
