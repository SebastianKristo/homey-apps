'use strict';

// Dieselbil å sammenligne med (1.4.0) og dieselprisen.
//
// Bilene: forbruket er reelt snitt fra eiernes egne målinger (Honest John «Real MPG», omregnet fra mpg til liter per mil),
// ikke EU-tallet, som er for lavt (A6 2.0 TDI 2011: 0,49 l/mil oppgitt). Tank = standard tankstørrelse. «egen» bruker
// lading.liter_per_mil og lading.tank fra innstillingene.
//
// Pris: crowd-baserte pumpepriser (Drivstoffappen o.l.) har ikke noe åpent API, så det brukes ikke. Automatisk pris er
// SSBs offisielle månedssnitt for autodiesel (tabell 09654, landssnitt med avgifter). Egen pris i innstillingene
// overstyrer (lading.dieselpris_auto = false).

const BILER = {
  a6_2011_20tdi: { navn: 'Audi A6 2.0 TDI (2011)', liter_per_mil: 0.64, tank: 65 },
  a6_2011_30tdi: { navn: 'Audi A6 3.0 TDI quattro (2011)', liter_per_mil: 0.69, tank: 75 },
};

const SSB = 'https://data.ssb.no/api/v0/no/table/09654';
const TTL = 12 * 3600000;
const KEY = 'dieselpris';

function bil(c) {
  const b = BILER[c.diesel_bil];
  if (b) return { id: c.diesel_bil, ...b };
  return { id: 'egen', navn: String(c.diesel_navn || '').trim() || 'Dieselbil', liter_per_mil: Number(c.liter_per_mil) || 0.6, tank: Number(c.tank) || 60 };
}

async function json(url, opt = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { ...opt, signal: ctl.signal, headers: { Accept: 'application/json', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (!r.ok) throw new Error(`SSB ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Siste måned i tabell 09654: finn variabelen med «diesel» blant verdiene og spør etter siste periode.
async function hentSsb() {
  const meta = await json(SSB);
  const vars = (meta && meta.variables) || [];
  const query = [];
  let funnet = false;
  for (const v of vars) {
    const texts = v.valueTexts || [], vals = v.values || [];
    if (v.time || /^tid$/i.test(v.code)) { query.push({ code: v.code, selection: { filter: 'top', values: ['1'] } }); continue; }
    let i = texts.findIndex((t) => /diesel/i.test(t) && /avgift|dutiable|auto/i.test(t));
    if (i < 0) i = texts.findIndex((t) => /diesel/i.test(t));
    if (i >= 0) { funnet = true; query.push({ code: v.code, selection: { filter: 'item', values: [vals[i]] } }); continue; }
    // innholdet: pris (kr per liter)
    const j = Math.max(0, texts.findIndex((t) => /pris|price/i.test(t)));
    query.push({ code: v.code, selection: { filter: 'item', values: [vals[j]] } });
  }
  if (!funnet) throw new Error('SSB: fant ikke diesel');
  const d = await json(SSB, { method: 'POST', body: JSON.stringify({ query, response: { format: 'json-stat2' } }) });
  const val = d && Array.isArray(d.value) ? d.value.find((x) => typeof x === 'number') : null;
  if (!(val > 5 && val < 60)) throw new Error('SSB: ugyldig pris');
  let periode = '';
  try { const tid = Object.values(d.dimension).find((x) => x && x.category && /tid|måned|month/i.test(x.label || '')) || d.dimension.Tid; periode = Object.values(tid.category.label)[0] || ''; } catch (e) { /* */ }
  return { pris: Math.round(val * 100) / 100, periode: String(periode), kilde: 'ssb' };
}

class Diesel {

  constructor(app) {
    this.app = app;
    this.siste = app.homey.settings.get(KEY) || null; // { pris, periode, kilde, t }
    this.feil = '';
    this.busy = null;
  }

  async oppdater(force = false) {
    if (!force && this.siste && Date.now() - this.siste.t < TTL) return this.siste;
    if (this.busy) return this.busy;
    this.busy = hentSsb().then((r) => {
      this.siste = { ...r, t: Date.now() };
      this.feil = '';
      this.app.homey.settings.set(KEY, this.siste);
      return this.siste;
    }).catch((e) => { this.feil = String(e.message || e); return this.siste; }).finally(() => { this.busy = null; });
    return this.busy;
  }

  // Prisen som brukes nå: egen pris når automatikken er av, ellers SSB (eller egen pris til SSB har svart)
  pris(c) {
    const egen = Number(c.dieselpris) || 21;
    if (c.dieselpris_auto === false || !this.siste) return { pris: egen, kilde: 'egen', periode: '', feil: c.dieselpris_auto === false ? '' : this.feil };
    return { pris: this.siste.pris, kilde: this.siste.kilde, periode: this.siste.periode, feil: this.feil };
  }
}

Diesel.BILER = BILER;
Diesel.bil = bil;
module.exports = Diesel;
