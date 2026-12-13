'use strict';

// Enhetsforbruk (1.5.0) – KI Enhetsforbruk for Homey. Finner selv alle enheter som måler strøm, og fører kWh og kroner
// per enhet for i dag, denne måneden og i år – med spotpris og med Norgespris – pluss hele huset fra hovedmåleren.
//
// Slik regnes det (samme regler som ki-enhetsforbruk i Home Assistant):
//  • Hvert minutt leses enhetene. Har enheten en energimåler (meter_power), er forbruket økningen siden forrige avlesning.
//    Første avlesning er bare et utgangspunkt. Faller måleren under 90 % av forrige verdi, er den nullstilt (økningen =
//    ny verdi); mindre fall er støy og hoppes over.
//  • Uten energimåler: effekten (measure_power, ellers Homeys eget anslag i energyObj) × tiden siden sist (maks 5 min).
//  • Kroner = kWh × prisen akkurat nå fra KI Energi. Spot = spotpris + nettleie/avgifter; Norgespris = fast energipris
//    (standard 0,50 kr inkl. mva) + det samme påslaget. Mangler prisen, brukes siste kjente.
//  • Dag og måned nullstilles ved midnatt / månedsskifte (norsk tid); forrige periode tas vare på.
//  • Hovedmåleren (Homeys «kumulative» måler: HAN/Tibber Pulse o.l.) er hele huset. Uten den = summen av enhetene.
//    Døgn og måneder for huset arkiveres (400 døgn, 120 måneder).
//
// Kategorier og kurser finnes automatisk (klasse, app og navn → Oppvarming, Belysning, Hvitvarer, Elbil …; sonen = rom).
// Kurs (f.eks. «K3») hentes fra navnet eller sonen når det står der, ellers kan det settes per enhet i innstillingene
// (forbruk.overstyr: [{ id, kategori, kurs, amp, skjul }]).
//
// Lagres i innstillingen «forbruk»: { enheter: { <id>: { navn, base, t, d, m, a, fd, fm } }, hus: {…}, dager, maneder }.

const KEY = 'forbruk';
const MIN = 60000;
const RESET = 0.9;

const rund = (x, n = 3) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n);
const cap = (d, c) => { const x = d && d.capabilitiesObj && d.capabilitiesObj[c]; return x && x.value != null ? x.value : null; };
const har = (d, c) => !!(d && d.capabilitiesObj && c in d.capabilitiesObj);
const appOf = (d) => { const m = /^homey:app:([^:]+)/.exec(String(d.driverId || d.driverUri || '')); return m ? m[1] : String(d.ownerUri || '').replace(/^homey:app:/, ''); };
const osloDel = (ms) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const g = (t) => (p.find((x) => x.type === t) || {}).value;
  return { dag: `${g('year')}-${g('month')}-${g('day')}`, mnd: `${g('year')}-${g('month')}`, aar: g('year') };
};

// Kategoriene (samme som Strøm → Kurser i KI MSH). Rekkefølgen avgjør: første treff vinner.
const KAT = [
  { id: 'elbil', navn: 'Elbil', ikon: 'mdi:ev-station', farge: 'var(--green)', klasse: /evcharger/, navn_rx: /zaptec|easee|lader|elbil|wallbox|go-?e/i },
  { id: 'varmtvann', navn: 'Varmtvann', ikon: 'mdi:water-boiler', farge: 'var(--orange)', klasse: /boiler|waterheater/, navn_rx: /bereder|vvb|varmtvann|water ?heater|høiax|hoiax|oso\b/i, under: 'oppvarming' },
  { id: 'varmepumpe', navn: 'Varmepumpe', ikon: 'mdi:heat-pump', farge: 'var(--blue)', klasse: /airconditioning|heatpump/, navn_rx: /varmepumpe|heat ?pump|luft.?luft|mitsubishi|daikin|panasonic/i, under: 'oppvarming' },
  { id: 'gulvvarme', navn: 'Gulvvarme', ikon: 'mdi:heating-coil', farge: 'var(--orange)', navn_rx: /gulv|varmekabel|floor/i, under: 'oppvarming' },
  { id: 'panelovn', navn: 'Panelovner', ikon: 'mdi:radiator', farge: 'var(--red)', klasse: /heater|thermostat/, navn_rx: /panel|ovn\b|radiator|oljefyr|varmeovn|håndkle|handkle|adax|mill\b|glamox|nobø|nobo/i, under: 'oppvarming' },
  { id: 'hvitvarer', navn: 'Hvitvarer', ikon: 'mdi:fridge', farge: 'var(--blue)', klasse: /fridge|freezer|washer|dryer|dishwasher|oven|cooktop|kettle|coffeemachine|microwave/, navn_rx: /kjøl|kjol|frys|komfyr|platetopp|steke|oppvask|vaskemaskin|tørk|tork|mikro|kaffe|vannkoker|fridge|freezer|washer|dryer/i },
  { id: 'belysning', navn: 'Belysning', ikon: 'mdi:lamp', farge: 'var(--yellow)', klasse: /^light$/, navn_rx: /lys\b|lampe|light|spot\b|led\b/i },
  { id: 'media', navn: 'Media', ikon: 'mdi:television', farge: 'var(--purple)', klasse: /^(tv|speaker|amplifier|settopbox|mediaplayer)$/, navn_rx: /\btv\b|sonos|høyttaler|forsterker|receiver|apple tv|playstation|xbox/i },
  { id: 'data', navn: 'Data og nettverk', ikon: 'mdi:nas', farge: 'var(--gray800)', app_rx: /ubnt\.unifi$|unraid|synology|macbridge/i, navn_rx: /\bnas\b|server|router|switch|usw|u7|access ?point|unraid|\bpc\b|mac\b|skjerm|monitor|printer/i },
];
const OPPV = { id: 'oppvarming', navn: 'Oppvarming', ikon: 'mdi:heating-coil', farge: 'var(--red)' };
const OVRIG = { id: 'ovrig', navn: 'Øvrig', ikon: 'mdi:power-plug', farge: 'var(--gray700)' };
const KATER = [...KAT, OPPV, OVRIG];

// Enheter som ikke er forbrukere: grupper (dobbeltelling), bilen (laderen teller), solceller/batteri, selve Homey
const IKKE = /devicegroups|com\.tesla\.car|solar|solcell|inverter|battery|batteri|homey:manager/i;

function kategori(d, sone) {
  const kl = String(d.virtualClass || d.class || ''), navn = `${d.name || ''} ${sone || ''}`, app = appOf(d);
  for (const k of KAT) {
    if ((k.klasse && k.klasse.test(kl)) || (k.app_rx && k.app_rx.test(app)) || (k.navn_rx && k.navn_rx.test(d.name || ''))) return k.id;
  }
  if (/socket/.test(kl) && /varme|ovn/i.test(navn)) return 'panelovn';
  return 'ovrig';
}

// «K3», «Kurs 12», «K 7 Stue» i navn eller sone → «K3» / «K12» …
function kursAv(...tekst) {
  for (const t of tekst) { const m = /\b(?:kurs|k)\s?-?(\d{1,2})\b/i.exec(String(t || '')); if (m) return 'K' + Number(m[1]); }
  return null;
}

// Hovedmåleren: Homeys kumulative måler (energyObj.cumulative), ellers en HAN-/strømmålerapp
const erHoved = (d) => !!(d && ((d.energyObj && d.energyObj.cumulative) || (d.energy && d.energy.cumulative)
  || /tibber.*pulse|han|amsleser|ams\b|futurehome.*han|strømmåler|stromaler|power ?meter/i.test(`${d.name} ${appOf(d)} ${d.driverId || ''}`) && har(d, 'meter_power')));
const maalerAv = (d) => {
  if (har(d, 'meter_power.imported')) return cap(d, 'meter_power.imported');
  if (har(d, 'meter_power')) return cap(d, 'meter_power');
  const k = Object.keys(d.capabilitiesObj || {}).find((c) => /^meter_power(\.|$)/.test(c) && !/export|produced|session|current_session/.test(c));
  return k ? cap(d, k) : null;
};
const effektAv = (d) => {
  const p = cap(d, 'measure_power');
  if (p != null && isFinite(p)) return Number(p);
  const e = d.energyObj || {};
  if (typeof e.W === 'number') return e.W;
  return null;
};

const tom = (id) => ({ id, kwh: 0, spot: 0, np: 0 });

// Ren funksjon (testbar): økningen fra en måler med baseline-, nullstillings- og støyreglene
function okning(forrige, ny) {
  if (ny == null || !isFinite(ny)) return { delta: 0, base: forrige };
  if (forrige == null) return { delta: 0, base: ny };
  if (ny >= forrige) return { delta: ny - forrige, base: ny };
  if (ny < forrige * RESET) return { delta: ny, base: ny };
  return { delta: 0, base: forrige };
}

class Forbruk {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    const s = this.homey.settings.get(KEY) || {};
    this.d = { enheter: s.enheter || {}, hus: s.hus || null, dager: s.dager || [], maneder: s.maneder || [] };
    this.live = { t: 0, effekt_w: null, hoved: null, kilde: null };
    this.lagret = 0;
  }

  get c() { return (this.app.config && this.app.config.forbruk) || {}; }

  start() {
    this.homey.setTimeout(() => this.tick().catch(this.app.error), 25000);
    this.homey.setInterval(() => this.tick().catch(this.app.error), MIN);
  }

  // Pris akkurat nå: { spot, np } kr/kWh inkl. nettleie og avgifter (fra KI Energi via Lading.hentPris)
  async priser() {
    const P = this.app.lading ? await this.app.lading.hentPris() : {};
    const total = P.total, nett = total != null && P.strompris != null ? total - P.strompris : total != null && P.spot != null && !P.norgespris_aktiv ? total - P.spot : 0;
    const npEnergi = Number(this.c.norgespris) || 0.5;
    const spot = P.spot != null ? P.spot + nett : total;
    const np = total != null || P.spot != null ? npEnergi + nett : null;
    if (spot != null) this.sistePris = { spot, np };
    return this.sistePris || { spot: null, np: null };
  }

  overstyr(id) { return (this.c.overstyr || []).find((o) => o && o.id === id) || {}; }

  // Legg kWh til en post (dag/måned/år) og rull periodene ved behov
  legg(p, kwh, pris, nå) {
    const { dag, mnd, aar } = osloDel(nå);
    if (!p.d || p.d.id !== dag) { if (p.d && p.d.kwh) p.fd = p.d; p.d = tom(dag); }
    if (!p.m || p.m.id !== mnd) { if (p.m && p.m.kwh) p.fm = p.m; p.m = tom(mnd); }
    if (!p.a || p.a.id !== aar) { if (p.a && p.a.kwh) p.fa = p.a; p.a = tom(aar); }
    if (!(kwh > 0)) return;
    for (const x of [p.d, p.m, p.a]) {
      x.kwh += kwh;
      if (pris.spot != null) x.spot += kwh * pris.spot;
      if (pris.np != null) x.np += kwh * pris.np;
    }
  }

  async tick() {
    const nå = Date.now();
    const [devs, zones] = await Promise.all([this.app.api.devices.getDevices(), this.app.api.zones.getZones().catch(() => ({}))]);
    const pris = await this.priser();
    const sone = (id) => (zones[id] && zones[id].name) || '';
    const alle = Object.values(devs || {});
    const hoved = alle.find((d) => erHoved(d) && maalerAv(d) != null) || null;
    const sett = new Set();
    let sumW = 0;

    // Huset (hovedmåleren)
    if (hoved) {
      const h = this.d.hus || (this.d.hus = { id: hoved.id, navn: hoved.name });
      if (h.id !== hoved.id) Object.assign(h, { id: hoved.id, navn: hoved.name, base: null });
      const o = okning(h.base, Number(maalerAv(hoved)));
      h.base = o.base; h.t = nå;
      const fd = h.d && h.d.id, fm = h.m && h.m.id;
      this.legg(h, o.delta > 0 && o.delta < 200 ? o.delta : 0, pris, nå);
      this.arkiver(h, fd, fm);
    }

    for (const d of alle) {
      if (!d || d === hoved || d.available === false && !this.d.enheter[d.id]) continue;
      if (IKKE.test(`${appOf(d)} ${d.driverId || ''} ${d.class || ''}`)) continue;
      const m = maalerAv(d), w = effektAv(d);
      if (m == null && w == null) continue;
      const O = this.overstyr(d.id);
      sett.add(d.id);
      const e = this.d.enheter[d.id] || (this.d.enheter[d.id] = { navn: d.name });
      e.navn = d.name; e.sone = sone(d.zone); e.klasse = d.virtualClass || d.class || '';
      e.kat = O.kategori || kategori(d, e.sone);
      e.kurs = (O.kurs && (kursAv(O.kurs) || String(O.kurs).toUpperCase())) || kursAv(d.name, e.sone) || null;
      e.amp = O.amp || null;
      e.skjul = !!O.skjul;
      e.w = w != null ? Math.round(w) : null;
      if (w != null && !e.skjul) sumW += w;
      let kwh = 0;
      if (m != null) {
        const o = okning(e.base, Number(m)); e.base = o.base; kwh = o.delta; e.kilde = 'maaler';
      } else if (w != null) {
        const dt = e.t ? Math.min(5 * MIN, nå - e.t) : 0; kwh = (w / 1000) * (dt / 3600000); e.kilde = 'effekt';
      }
      if (!(kwh >= 0) || kwh > 50) kwh = 0;
      e.t = nå;
      this.legg(e, kwh, pris, nå);
    }
    // Enheter som er borte i 30 døgn fjernes
    for (const id of Object.keys(this.d.enheter)) if (!sett.has(id) && nå - (this.d.enheter[id].t || 0) > 30 * 86400000) delete this.d.enheter[id];

    // Uten hovedmåler: huset = summen av enhetene
    if (!hoved) this.d.hus = null;
    this.live = { t: nå, effekt_w: hoved ? effektAv(hoved) : Math.round(sumW), hoved: hoved ? { id: hoved.id, navn: hoved.name } : null, kilde: hoved ? 'hovedmaaler' : 'enheter', pris };
    if (nå - this.lagret > 5 * MIN) this.lagre();
  }

  // Døgn og måneder for huset før de rulles (400 døgn, 120 måneder)
  arkiver(h, fd, fm) {
    if (fd && h.fd && h.fd.id === fd && !this.d.dager.find((x) => x.id === fd)) { this.d.dager.push(this.post(h.fd)); this.d.dager = this.d.dager.slice(-400); this.lagre(); }
    if (fm && h.fm && h.fm.id === fm && !this.d.maneder.find((x) => x.id === fm)) { this.d.maneder.push(this.post(h.fm)); this.d.maneder = this.d.maneder.slice(-120); this.lagre(); }
  }

  lagre() { this.lagret = Date.now(); try { this.homey.settings.set(KEY, this.d); } catch (e) { this.app.error(e); } }

  post(p) { return p ? { id: p.id, kwh: rund(p.kwh), spot: rund(p.spot, 2), np: rund(p.np, 2) } : null; }

  // Status for KI MSH (GET /forbruk)
  status() {
    const nå = Date.now(), { dag, mnd, aar } = osloDel(nå);
    const gyldig = (p, id) => (p && p.id === id ? this.post(p) : { id, kwh: 0, spot: 0, np: 0 });
    const enheter = Object.entries(this.d.enheter).map(([id, e]) => ({
      id, navn: e.navn, sone: e.sone || null, klasse: e.klasse || null, kategori: e.kat || 'ovrig', kurs: e.kurs || null, amp: e.amp || null,
      skjul: !!e.skjul, kilde: e.kilde || null, effekt_w: e.w, dag: gyldig(e.d, dag), maaned: gyldig(e.m, mnd), aar: gyldig(e.a, aar),
      forrige_dag: this.post(e.fd), forrige_maaned: this.post(e.fm),
    })).sort((a, b) => (b.maaned.kwh - a.maaned.kwh) || String(a.navn).localeCompare(String(b.navn)));
    const synlig = enheter.filter((e) => !e.skjul);
    const sum = (k) => synlig.reduce((s, e) => ({ id: e[k].id, kwh: s.kwh + e[k].kwh, spot: s.spot + e[k].spot, np: s.np + e[k].np }), { id: '', kwh: 0, spot: 0, np: 0 });
    const H = this.d.hus;
    const hus = H ? { dag: gyldig(H.d, dag), maaned: gyldig(H.m, mnd), aar: gyldig(H.a, aar), forrige_dag: this.post(H.fd), forrige_maaned: this.post(H.fm) }
      : { dag: this.post(sum('dag')), maaned: this.post(sum('maaned')), aar: this.post(sum('aar')), forrige_dag: null, forrige_maaned: null };
    const kat = KATER.map((k) => {
      const ee = synlig.filter((e) => e.kategori === k.id || (k.id === 'oppvarming' && (KAT.find((x) => x.id === e.kategori) || {}).under === 'oppvarming'));
      return { id: k.id, navn: k.navn, ikon: k.ikon, farge: k.farge, under: k.under || null, enheter: ee.map((e) => e.id) };
    }).filter((k) => k.enheter.length);
    const kurser = [...new Set(synlig.map((e) => e.kurs).filter(Boolean))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
      .map((k) => ({ id: k, navn: k, amp: (synlig.find((e) => e.kurs === k && e.amp) || {}).amp || 16, enheter: synlig.filter((e) => e.kurs === k).map((e) => e.id) }));
    const rom = [...new Set(synlig.map((e) => e.sone).filter(Boolean))].sort().map((r) => ({ navn: r, enheter: synlig.filter((e) => e.sone === r).map((e) => e.id) }));
    return {
      integrasjon: 'ki_enhetsforbruk', oppdatert: this.live.t ? new Date(this.live.t).toISOString() : null,
      kilde: this.live.kilde, hovedmaaler: this.live.hoved, effekt_w: this.live.effekt_w,
      pris: this.live.pris || null, norgespris_energi: Number(this.c.norgespris) || 0.5,
      hus, enheter, kategorier: kat, kurser, rom,
      dager: this.d.dager.slice(-95), maneder: this.d.maneder.filter((m) => m.id >= `${Number(aar) - 1}-01`),
      umaalt: hus.dag && this.live.kilde === 'hovedmaaler' ? { dag: rund(Math.max(0, hus.dag.kwh - sum('dag').kwh)) } : null,
    };
  }

  // Eldre måned (KI MSH-kalenderen): døgnene i måneden og alle månedene det året
  historikk(maned) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(maned || ''));
    if (!m) throw new Error('maned=YYYY-MM');
    return { maned, dager: this.d.dager.filter((x) => x.id.startsWith(maned)), maneder: this.d.maneder.filter((x) => x.id.startsWith(m[1])) };
  }
}

Forbruk.okning = okning;
Forbruk.kategori = kategori;
Forbruk.kursAv = kursAv;
Forbruk.KATER = KATER;
module.exports = Forbruk;
