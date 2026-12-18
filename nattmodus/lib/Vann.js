'use strict';

// Vannforbruk (1.6.0; 1.6.1: sensorene kan velges i innstillingene) – KI Vann for Homey. Finner husets vannmåler (meter_water, f.eks. Quandify Water Grip) og anslår
// hvor vannet gikk: dusj, toalett, håndvask, oppvask/matlaging, vaskemaskin, oppvaskmaskin, utendørs og udefinert.
//
// Måleren melder gjerne bare én gang i timen. Derfor samles «spor» hvert minutt mellom to avlesninger:
//  • bevegelse på bad, toalett, kjøkken og vaskerom (besøk og minutter), og fuktigheten på badet (stiger når noen dusjer)
//  • effekten til vaskemaskin og oppvaskmaskin (går de?), og vanningsanlegget (minutter med åpne soner)
//  • hvem som er hjemme (Homey-brukernes tilstedeværelse) og tiden på døgnet
// Når måleren øker, fordeles literne på det som skjedde i vinduet: hvert spor har en rate (L per dusjminutt, L per
// toalettbesøk, L per minutt vaskemaskin …). Det sporene ikke forklarer, fordeles etter døgnprofilen (hva vannet pleier å
// gå til på denne tiden) når noen er hjemme – resten er «udefinert».
//
// Modellen lærer av seg selv (som klimastyringen i KI Energi): etter hvert vindu flyttes ratene mot det måleren faktisk
// viste – mest for det sporet som dominerte vinduet, og dobbelt så fort når bare ett spor var aktivt («rent» vindu).
// Vinduer med spor, men uten vann, trekker ratene ned. Døgnprofilen (24 timer × kategori) glattes inn fra det sporene
// forklarer. Ratene holdes innenfor fornuftige grenser, så en rar time ikke ødelegger modellen.
//
// Lagres i innstillingen «vann»: { base, t0, spor, dag, dager[], modell: { rate, n, rene, profil, vinduer } }.

const KEY = 'vann';
const MIN = 60000;
const H = 3600000;

const KAT = ['dusj', 'toalett', 'handvask', 'oppvask_og_matlaging', 'vaskemaskin', 'oppvaskmaskin', 'utendors', 'basis_og_udefinert'];
const NAVN = { dusj: 'Dusj', toalett: 'Toalett', handvask: 'Håndvask', oppvask_og_matlaging: 'Oppvask', vaskemaskin: 'Vaskemaskin', oppvaskmaskin: 'Oppvaskmaskin', utendors: 'Utendørs', basis_og_udefinert: 'Udefinert' };

// Sporene: [kategori, startrate, min, maks] – L per enhet (dusj/kjøkken/maskiner/vanning: per minutt, besøk: per besøk)
const SPOR = {
  dusj_min: ['dusj', 9, 4, 16],
  besok: ['toalett', 6, 3, 12],
  vask: ['handvask', 1.5, 0.5, 4],
  kjokken_min: ['oppvask_og_matlaging', 0.6, 0.1, 3],
  vaskemaskin_min: ['vaskemaskin', 0.8, 0.2, 2.5],
  oppvaskmaskin_min: ['oppvaskmaskin', 0.1, 0.03, 0.5],
  vanning_min: ['utendors', 10, 1, 40],
};

// Døgnprofilen før noe er lært: andel per kategori for natt / morgen / dag / kveld
const PROFIL0 = (h) => (h < 6 ? { toalett: 0.8, handvask: 0.2 }
  : h < 10 ? { dusj: 0.6, toalett: 0.25, handvask: 0.15 }
    : h < 17 ? { toalett: 0.5, handvask: 0.2, oppvask_og_matlaging: 0.3 }
      : h < 23 ? { oppvask_og_matlaging: 0.4, toalett: 0.3, dusj: 0.2, handvask: 0.1 } : { toalett: 0.7, handvask: 0.3 });

const rund = (x, n = 1) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n);
const klem = (x, a, b) => Math.max(a, Math.min(b, x));
const cap = (d, c) => { const x = d && d.capabilitiesObj && d.capabilitiesObj[c]; return x && x.value != null ? x.value : null; };
const capT = (d, c) => { const x = d && d.capabilitiesObj && d.capabilitiesObj[c]; return x && x.lastUpdated ? new Date(x.lastUpdated).getTime() : 0; };
const har = (d, c) => !!(d && d.capabilitiesObj && c in d.capabilitiesObj);
const appOf = (d) => { const m = /^homey:app:([^:]+)/.exec(String(d.driverId || d.driverUri || '')); return m ? m[1] : String(d.ownerUri || '').replace(/^homey:app:/, ''); };
const osloDel = (ms) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const g = (t) => (p.find((x) => x.type === t) || {}).value;
  return { dag: `${g('year')}-${g('month')}-${g('day')}`, time: Number(g('hour')) % 24 };
};

// Rommene sporene hører til (sonens navn + enhetens navn)
const ROM = {
  bad: /\bbad(et|erom)?\b|bath|dusj|shower/i,
  wc: /\bwc\b|\bdo(en)?\b|toalett|toilet|gjestetoalett/i,
  kjokken: /kj[øo]kken|kitchen/i,
  vaskerom: /vaskerom|laundry|grovkj/i,
};
const romAv = (tekst) => Object.keys(ROM).find((r) => ROM[r].test(tekst)) || null;
const VASKEM = /vaskemaskin|washing|washer|\bvask\b/i, OPPVASKM = /oppvaskmaskin|dishwasher/i, TORK = /t[øo]rketrommel|dryer|tumble/i;
const VANNING = /opensprinkler|sprinkl|vanning|irrig|gardena|drypp/i;
// Vannmålere som ikke er husets: vanning, basseng, varmtvann-/energimålere
const IKKE_HUS = /opensprinkler|sprinkl|vanning|irrig|basseng|pool|spa\b|hage/i;

// Vannmåler-verdien på en enhet (1.6.2): meter_water, underkapabiliteter (meter_water.total …) eller appens egen
// (f.eks. Quandify: navn/tittel med vann/water + total/volum, eller enhet m³/L). Ikke temperatur, flyt (L/min) eller alarmer.
function maalerKap(d) {
  const co = (d && d.capabilitiesObj) || {};
  const K = Object.keys(co).map((c) => {
    const o = co[c] || {}, u = String(o.units && typeof o.units === 'object' ? o.units.en || Object.values(o.units)[0] : o.units || '').trim();
    const tt = `${c} ${typeof o.title === 'object' && o.title ? o.title.en || Object.values(o.title)[0] : o.title || ''}`.toLowerCase();
    if (/^(measure_temperature|measure_battery|alarm_|measure_signal|measure_rssi)/.test(c) || /\/(min|h|s)\b|per (min|hour)/i.test(u) || /flow|flyt|rate|temp|pressure|trykk|leak|lekk/.test(tt)) return null;
    const vol = /^(m3|m³|l|liter|litre|liters|litres)$/i.test(u), std = /^meter_water(\.|$)/.test(c), vann = /water|vann|volume|volum/.test(tt);
    if (!std && !(vann && (vol || /total|meter|måler|maaler|consum|forbruk|usage/.test(tt))) && !(vol && /^meter_/.test(c))) return null;
    if (o.value != null && typeof o.value !== 'number') return null;
    // Rang: meter_water først, så «total», så resten; dag-/uke-/månedstellere sist (de nullstilles)
    const rang = (c === 'meter_water' ? 0 : std ? 1 : 2) + (/total|sum|kumul|cumul/.test(tt) ? 0 : 0.5) + (/day|dag|today|week|uke|month|måned|hour|time|last|siste/.test(tt) ? 3 : 0) + (o.value == null ? 0.2 : 0);
    return { kap: c, tilL: /^l/i.test(u) ? 1 : 1000, rang };
  }).filter(Boolean).sort((a, b) => a.rang - b.rang);
  return K[0] || null;
}

const tomSpor = (t) => ({ t0: t, min: 0, f: { dusj_min: 0, besok: 0, vask: 0, kjokken_min: 0, vaskemaskin_min: 0, oppvaskmaskin_min: 0, vanning_min: 0 }, hjemme: 0, rom: {}, fukt: {}, aktiv: {} });
const nyModell = () => ({ rate: Object.fromEntries(Object.entries(SPOR).map(([k, v]) => [k, v[1]])), n: 0, rene: {}, profil: {}, vinduer: 0 });

// ── Rene funksjoner (testbare) ──────────────────────────────────────────────────────────────────────────────────

// Fordel A liter på kategoriene ut fra sporene f, ratene og døgnprofilen. Returnerer { kat, forklart, anslag, P }.
function fordel(A, f, modell, { time = 12, hjemme = 1 } = {}) {
  const rate = (modell && modell.rate) || {};
  const p = {}, tak = {};
  let P = 0, T = 0;
  for (const [k, [, r0, , mx]] of Object.entries(SPOR)) {
    const x = Number(f[k]) || 0; if (!(x > 0)) continue;
    p[k] = (rate[k] || r0) * x; tak[k] = mx * x; P += p[k]; T += tak[k];
  }
  const kat = Object.fromEntries(KAT.map((k) => [k, 0]));
  if (!(A > 0)) return { kat, forklart: 0, anslag: 0, P };
  let rest = A;
  if (P > 0) {
    const s = Math.min(1, A / P);
    for (const k of Object.keys(p)) { const l = p[k] * s; kat[SPOR[k][0]] += l; rest -= l; }
    // Mer vann enn sporene sier: strekk hvert spor opp mot taket sitt (maksraten), i forhold til rommet de har igjen
    if (rest > 0.01 && T > P) {
      const s2 = Math.min(1, rest / (T - P));
      for (const k of Object.keys(p)) { const l = (tak[k] - p[k]) * s2; kat[SPOR[k][0]] += l; rest -= l; }
    }
  }
  const forklart = A - Math.max(0, rest);
  // Resten: etter døgnprofilen når noen er hjemme (anslag) – halvparten, resten er udefinert. Ingen hjemme: alt udefinert.
  let anslag = 0;
  if (rest > 0.01 && hjemme > 0) {
    const lært = modell && modell.profil && modell.profil[time];
    const pr = lært && lært.n >= 6 ? lært.a : PROFIL0(time);
    const sum = Object.values(pr).reduce((a, b) => a + b, 0) || 1;
    anslag = rest * 0.5;
    for (const [k, a] of Object.entries(pr)) kat[k] += anslag * (a / sum);
    rest -= anslag;
  }
  kat.basis_og_udefinert += Math.max(0, rest);
  return { kat, forklart, anslag, P };
}

// Lær av vinduet: flytt ratene mot det måleren viste. Muterer og returnerer modellen.
function laer(modell, A, f, { time = 12 } = {}) {
  const m = modell || nyModell();
  const aktive = Object.keys(SPOR).filter((k) => (Number(f[k]) || 0) > 0);
  if (!aktive.length) return m;
  let P = 0; const p = {};
  for (const k of aktive) { p[k] = (m.rate[k] || SPOR[k][1]) * f[k]; P += p[k]; }
  if (!(P > 0)) return m;
  // Besøk gir både toalett og håndvask – de regnes som ett spor når vi teller «rene» vinduer
  const grupper = new Set(aktive.map((k) => (k === 'vask' ? 'besok' : k)));
  const ren = grupper.size === 1;
  const mu = ren ? 0.3 : 0.12;
  const avvik = klem((A - P) / P, -0.5, 1);
  for (const k of aktive) {
    const [, , mn, mx] = SPOR[k];
    m.rate[k] = rund(klem((m.rate[k] || SPOR[k][1]) * (1 + mu * avvik * (p[k] / P)), mn, mx), 4);
    if (ren) m.rene[k] = (m.rene[k] || 0) + 1;
  }
  m.n = (m.n || 0) + 1;
  // Døgnprofilen: andelene sporene forklarte denne timen, glattet inn
  if (A > 0.5) {
    const F = fordel(A, f, m, { time, hjemme: 0 }).kat, s = A - F.basis_og_udefinert;
    if (s > 0.5) {
      const pr = m.profil[time] || (m.profil[time] = { n: 0, a: {} });
      const a = pr.n ? 0.15 : 1;
      for (const k of KAT) { if (k === 'basis_og_udefinert') continue; const v = F[k] / s; pr.a[k] = rund((pr.a[k] || 0) * (1 - a) + v * a, 4); if (pr.a[k] < 0.005) delete pr.a[k]; }
      pr.n += 1;
    }
  }
  return m;
}

// Sikkerhet (%) for en kategori i et vindu: sporene + hvor mange rene vinduer modellen har lært av
function sikkerhet(modell, spor, fraSpor) {
  if (!fraSpor) return 35;
  return Math.round(klem(55 + 5 * Math.min(8, (modell.rene && modell.rene[spor]) || 0), 55, 95));
}

class Vann {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    const s = this.homey.settings.get(KEY) || {};
    this.d = { base: s.base == null ? null : s.base, maaler: s.maaler || null, spor: s.spor || null, dag: s.dag || null, dager: s.dager || [], modell: { ...nyModell(), ...(s.modell || {}) } };
    this.d.modell.rate = { ...nyModell().rate, ...(this.d.modell.rate || {}) };
    this.live = { t: 0 };
    this.lagret = 0;
  }

  get c() { return (this.app.config && this.app.config.vann) || {}; }

  start() {
    this.homey.setTimeout(() => this.tick().catch(this.app.error), 35000);
    this.homey.setInterval(() => this.tick().catch(this.app.error), MIN);
  }

  // Husets vannmåler: valgt i innstillingene, ellers Quandify, ellers første meter_water som ikke er vanning/basseng
  finnMaaler(alle, sone) {
    const kand = alle.filter((d) => d && maalerKap(d));
    this.maalere = kand.map((d) => ({ id: d.id, navn: d.name, sone: sone(d.zone), kap: maalerKap(d).kap }));
    // Feilsøking (1.6.2): vannmåler-apper uten en verdi vi kjenner igjen – vis hva enheten har
    this.ukjente = alle.filter((d) => d && !maalerKap(d) && /quandify|water|vann/i.test(`${appOf(d)} ${d.driverId || ''}`) && !IKKE_HUS.test(`${appOf(d)} ${d.name}`))
      .map((d) => ({ navn: d.name, app: appOf(d), kap: Object.keys(d.capabilitiesObj || {}).map((c) => { const o = d.capabilitiesObj[c] || {}; return `${c}${o.units ? ' [' + o.units + ']' : ''}=${o.value}`; }) }));
    if (this.c.maaler) { const v = kand.find((d) => d.id === this.c.maaler); if (v) return v; }
    const hus = kand.filter((d) => !IKKE_HUS.test(`${appOf(d)} ${d.name} ${sone(d.zone)}`));
    return hus.find((d) => /quandify/i.test(appOf(d))) || hus[0] || null;
  }

  // Les sporene dette minuttet
  les(alle, sone, brukere, nå) {
    const S = this.d.spor || (this.d.spor = tomSpor(nå));
    S.min += 1;
    const hjemme = Object.values(brukere || {}).filter((u) => u && u.enabled !== false && u.present).length;
    S.hjemme += hjemme;
    const kilder = { bad: [], wc: [], kjokken: [], vaskerom: [], vaskemaskin: [], oppvaskmaskin: [], vanning: [], fukt: [] };
    const kand = { bevegelse: [], fukt: [], effekt: [], brytere: [] };
    // Valgt i innstillingene (1.6.1): en rolle med valgte enheter bruker bare dem; en tom rolle finner selv (navn/sone)
    const V = this.c.sensorer || {};
    const valgt = (r) => (Array.isArray(V[r]) && V[r].length ? V[r] : null);
    const iRolle = (r, d, auto) => (valgt(r) ? valgt(r).includes(d.id) : !!auto);
    const kort = (d) => ({ id: d.id, navn: d.name, sone: sone(d.zone) });
    const romAktiv = {};
    for (const d of alle) {
      if (!d) continue;
      const tekst = `${d.name || ''} ${sone(d.zone)}`, autoRom = romAv(tekst);
      const erBev = ['alarm_motion', 'alarm_presence', 'alarm_occupancy'].some((c) => har(d, c));
      if (erBev) kand.bevegelse.push(kort(d));
      if (har(d, 'measure_humidity')) kand.fukt.push(kort(d));
      if (har(d, 'measure_power')) kand.effekt.push(kort(d));
      if (har(d, 'onoff') && (VANNING.test(`${appOf(d)} ${d.name}`) || /sprinkler|valve|socket/.test(String(d.virtualClass || d.class || '')))) kand.brytere.push(kort(d));
      if (d.available === false) continue;
      // Rommet: valgt for et rom → det rommet; ellers navnet/sonen, så lenge det rommet ikke har egne valg
      const rom = (erBev && Object.keys(ROM).find((r) => valgt(r) && valgt(r).includes(d.id))) || (autoRom && !(erBev && valgt(autoRom)) ? autoRom : null);
      // Bevegelse / tilstedeværelse
      const bev = ['alarm_motion', 'alarm_presence', 'alarm_occupancy'].find((c) => har(d, c));
      if (bev && rom) {
        kilder[rom].push(kort(d));
        if (cap(d, bev) === true || nå - capT(d, bev) < MIN) romAktiv[rom] = true;
      }
      // Fuktighet på badet (stiger når noen dusjer)
      if (har(d, 'measure_humidity') && iRolle('fukt', d, autoRom === 'bad')) {
        const v = Number(cap(d, 'measure_humidity'));
        if (isFinite(v)) { kilder.fukt.push(kort(d)); const x = S.fukt[d.id] || (S.fukt[d.id] = { forste: v, maks: v }); x.maks = Math.max(x.maks, v); x.na = v; }
      }
      // Hvitevarer: går maskinen? (effekt over 10 W; tørketrommel bruker ikke vann)
      const w = cap(d, 'measure_power');
      const kl = String(d.virtualClass || d.class || '');
      if (w != null) {
        const tork = TORK.test(d.name || ''), autoOpp = !tork && (OPPVASKM.test(d.name || '') || kl === 'dishwasher'), autoVask = !tork && !autoOpp && (VASKEM.test(d.name || '') || kl === 'washer');
        if (iRolle('oppvaskmaskin', d, autoOpp)) { kilder.oppvaskmaskin.push(kort(d)); if (w > 10) S.f.oppvaskmaskin_min += 1; }
        else if (iRolle('vaskemaskin', d, autoVask)) { kilder.vaskemaskin.push(kort(d)); if (w > 10) S.f.vaskemaskin_min += 1; }
      }
    }
    // Vanningsanlegget: minutter med minst én åpen sone
    const vann = alle.filter((d) => d && d.available !== false && har(d, 'onoff') && iRolle('vanning', d, (VANNING.test(appOf(d)) || /sprinkler/.test(String(d.class || ''))) && !/controller|kontroller/i.test(String(d.driverId || ''))));
    this.kandidater = kand;
    if (vann.length) { kilder.vanning = vann.map(kort); if (vann.some((d) => cap(d, 'onoff') === true)) S.f.vanning_min += 1; }

    // Besøk og minutter per rom
    for (const rom of Object.keys(ROM)) {
      const R = S.rom[rom] || (S.rom[rom] = { min: 0, besok: 0, sist: 0, lengde: 0 });
      if (romAktiv[rom]) {
        if (nå - R.sist > 3 * MIN) { R.besok += 1; R.lengde = 0; if (rom === 'bad' || rom === 'wc') { S.f.besok += 1; S.f.vask += 1; } }
        R.min += 1; R.lengde += 1; R.sist = nå;
        if (rom === 'kjokken') S.f.kjokken_min += 1;
        // Dusj: på badet i mer enn 5 min sammenhengende (hvert minutt etter det teller), maks 20 min per besøk
        if (rom === 'bad' && R.lengde > 5 && R.lengde <= 25) S.f.dusj_min += 1;
      }
    }
    // Dusj uten langt besøk: fuktigheten på badet har steget minst 6 %-poeng i vinduet → minst 4 dusjminutter
    const stigning = Math.max(0, ...Object.values(S.fukt).map((x) => x.maks - x.forste));
    S.fuktStig = stigning;
    this.kilder = kilder;
    return { hjemme };
  }

  rull(nå) {
    const { dag } = osloDel(nå);
    if (this.d.dag && this.d.dag.id === dag) return;
    if (this.d.dag && this.d.dag.total > 0) {
      const g = this.d.dag;
      this.d.dager.push({ id: g.id, total: rund(g.total), kat: Object.fromEntries(Object.entries(g.kat).filter(([, v]) => v > 0.05).map(([k, v]) => [k, rund(v)])), personer: g.pn ? rund(g.ps / g.pn, 2) : null });
      this.d.dager = this.d.dager.slice(-400);
    }
    this.d.dag = { id: dag, total: 0, kat: Object.fromEntries(KAT.map((k) => [k, 0])), forklart: 0, hendelser: [], ps: 0, pn: 0 };
    this.lagre();
  }

  // Lukk vinduet: fordel literne, lag hendelser, lær
  lukk(L, nå) {
    const S = this.d.spor; if (!S) return;
    const f = { ...S.f };
    if ((S.fuktStig || 0) >= 6 && f.dusj_min < 4) f.dusj_min = 4;
    // Dusjbesøk teller ikke også som toalettbesøk når hele besøket var dusj
    const time = osloDel(S.t0 + (nå - S.t0) / 2).time, hjemme = S.min ? S.hjemme / S.min : 0;
    const M = this.d.modell;
    const F = fordel(L, f, M, { time, hjemme });
    const g = this.d.dag;
    if (L > 0) {
      g.total += L; g.forklart += F.forklart; g.ps += hjemme; g.pn += 1;
      const romNavn = { dusj: 'Bad', toalett: (S.rom.wc && S.rom.wc.besok) ? 'Toalett' : 'Bad', handvask: 'Bad', oppvask_og_matlaging: 'Kjøkken', vaskemaskin: 'Vaskerom', oppvaskmaskin: 'Kjøkken', utendors: 'Hage' };
      const sporAv = { dusj: 'dusj_min', toalett: 'besok', handvask: 'vask', oppvask_og_matlaging: 'kjokken_min', vaskemaskin: 'vaskemaskin_min', oppvaskmaskin: 'oppvaskmaskin_min', utendors: 'vanning_min' };
      const minAv = { dusj: f.dusj_min, oppvask_og_matlaging: f.kjokken_min, vaskemaskin: f.vaskemaskin_min, oppvaskmaskin: f.oppvaskmaskin_min, utendors: f.vanning_min };
      for (const k of KAT) {
        const l = F.kat[k]; g.kat[k] += l;
        if (l < 1) continue;
        const udef = k === 'basis_og_udefinert', fraSpor = !udef && (f[sporAv[k]] || 0) > 0;
        g.hendelser.push({
          time: new Date(S.t0).toISOString(), slutt: new Date(nå).toISOString(), category: udef ? 'uforklart' : k, room: udef ? '' : romNavn[k] || '',
          liters: rund(l), duration: minAv[k] ? Math.round(minAv[k]) : null, confidence: udef ? null : sikkerhet(M, sporAv[k], fraSpor),
          anslag: !udef && !fraSpor, hjemme: rund(hjemme, 1),
        });
      }
      g.hendelser = g.hendelser.slice(-80);
    }
    laer(M, L, f, { time });
    M.vinduer = (M.vinduer || 0) + 1;
    this.sisteVindu = { fra: new Date(S.t0).toISOString(), til: new Date(nå).toISOString(), liter: rund(L), spor: f, hjemme: rund(hjemme, 1), fordeling: Object.fromEntries(Object.entries(F.kat).filter(([, v]) => v > 0.05).map(([k, v]) => [k, rund(v)])) };
    this.d.spor = tomSpor(nå);
    this.lagre();
  }

  async tick() {
    const nå = Date.now();
    const [devs, zones, brukere] = await Promise.all([this.app.api.devices.getDevices(), this.app.api.zones.getZones().catch(() => ({})), this.app.api.users.getUsers().catch(() => ({}))]);
    const sone = (id) => (zones[id] && zones[id].name) || '';
    const alle = Object.values(devs || {});
    const m = this.finnMaaler(alle, sone);
    this.rull(nå);
    if (!m) { this.live = { t: nå, maaler: null }; return; }
    if (this.d.maaler !== m.id) { this.d.maaler = m.id; this.d.base = null; this.d.spor = null; }
    this.les(alle, sone, brukere, nå);
    const mk = maalerKap(m), tilL = mk.tilL;
    const v = Number(cap(m, mk.kap)) * tilL;
    if (!isFinite(v)) { this.live = { t: nå, maaler: { id: m.id, navn: m.name, app: appOf(m), kap: mk.kap, verdi_m3: null, venter: true } }; return; }
    const S = this.d.spor;
    if (this.d.base == null || v < this.d.base * 0.9) { this.d.base = v; this.d.spor = tomSpor(nå); }
    else {
      const L = v - this.d.base, lengde = nå - S.t0;
      // Måleren har økt (og vinduet er minst 10 min) → fordel. Ingen økning på 90 min → tomt vindu (lærer at sporene
      // ikke ga vann). Urimelige hopp (over 5 m³) hoppes over.
      if (L > 0.05 && lengde >= 10 * MIN) { this.d.base = v; if (L < 5000) this.lukk(L, nå); else this.d.spor = tomSpor(nå); }
      else if (lengde >= 90 * MIN && !(L > 0.05)) this.lukk(0, nå);
    }
    this.live = {
      t: nå, maaler: { id: m.id, navn: m.name, app: appOf(m), kap: mk.kap, verdi_m3: rund(v / 1000, 3), oppdatert: capT(m, mk.kap) ? new Date(capT(m, mk.kap)).toISOString() : null,
        temperatur: har(m, 'measure_temperature') ? cap(m, 'measure_temperature') : null, lekkasje: har(m, 'alarm_water') ? !!cap(m, 'alarm_water') : null },
    };
    if (nå - this.lagret > 10 * MIN) this.lagre();
  }

  lagre() { this.lagret = Date.now(); try { this.homey.settings.set(KEY, this.d); } catch (e) { this.app.error(e); } }

  // Status for KI MSH (GET /vann)
  status() {
    const nå = Date.now(), { dag } = osloDel(nå);
    const g = this.d.dag && this.d.dag.id === dag ? this.d.dag : { total: 0, kat: {}, forklart: 0, hendelser: [], ps: 0, pn: 0 };
    const M = this.d.modell, pris = Number(this.c.pris_m3) || 0;
    const kat = Object.fromEntries(KAT.map((k) => [k, rund(g.kat[k] || 0)]));
    const størst = KAT.filter((k) => k !== 'basis_og_udefinert' && kat[k] > 0).sort((a, b) => kat[b] - kat[a])[0];
    const personer = g.pn ? g.ps / g.pn : null;
    return {
      integrasjon: 'ki_vann', oppdatert: this.live.t ? new Date(this.live.t).toISOString() : null,
      maaler: this.live.maaler || null, mal: Number(this.c.mal) || 400, pris_m3: pris || null,
      i_dag: {
        id: dag, total: rund(g.total), kat, kr: pris ? rund((g.total / 1000) * pris, 2) : null,
        forklart: g.total > 0 ? Math.round(((g.total - (g.kat.basis_og_udefinert || 0)) / g.total) * 100) : null,
        per_person: personer && personer >= 0.5 ? rund(g.total / personer) : null, storste: størst ? NAVN[størst] : null,
      },
      hendelser: g.hendelser || [],
      modell: {
        tilstand: (M.n || 0) >= 48 ? 'trent' : (M.n || 0) > 0 ? 'lærer' : 'ny', vinduer: M.vinduer || 0, laert: M.n || 0,
        rater: Object.fromEntries(Object.keys(SPOR).map((k) => [k, { kategori: SPOR[k][0], verdi: M.rate[k], start: SPOR[k][1], rene: (M.rene && M.rene[k]) || 0 }])),
        profil_timer: Object.keys(M.profil || {}).length,
      },
      kilder: this.kilder || null, kandidater: this.kandidater ? { ...this.kandidater, maalere: this.maalere || [] } : { maalere: this.maalere || [] }, ukjente_maalere: this.ukjente || [], siste_vindu: this.sisteVindu || null,
      dager: this.d.dager.slice(-95),
    };
  }

  // Lær på nytt fra start (innstillingene)
  nullstill() { this.d.modell = nyModell(); this.lagre(); return this.status().modell; }
}

Vann.fordel = fordel;
Vann.laer = laer;
Vann.nyModell = nyModell;
Vann.romAv = romAv;
Vann.maalerKap = maalerKap;
Vann.KAT = KAT;
Vann.SPOR = SPOR;
module.exports = Vann;
