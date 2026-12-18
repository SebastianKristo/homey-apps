'use strict';

// Standardoppsett. Lagres i appens innstillinger under «config»; merge() fyller inn manglende felter.
const DEFAULTS = {
  auto_on: {
    time: '', // på ved klokkeslett ('' = av) – av til brukeren velger selv
    sleep: false, // på når alle som er hjemme sover (Homey-brukernes Våken/Sover)
  },
  auto_off: {
    weekday: '06:30', // av ved vekketid man–fre ('' = av)
    weekend: '08:30', // av ved vekketid lør–søn ('' = av)
    wake: true, // av når noen som er hjemme våkner (etter «earliest»)
    earliest: '05:00',
    away: true, // av når alle har dratt
  },
  on_actions: {
    lights: false, // slukk lys (bare når brukeren har slått det på)
    zones: [], // tom = hele huset
    exclude: [], // enhets-ID-er som får stå på (nattlys o.l.)
    media: false, // pause musikk/TV som spiller
    alarm: '', // '' | 'partially_armed' | 'armed' (Hjemmealarm-appen)
  },
  off_actions: {
    alarm: '', // '' | 'disarmed'
  },
  // Opphold (hvem som sover her): stedets navn (tom = Homeyens navn) og rolle ('hjem' | 'hytte' | '')
  opphold: {
    enabled: true,
    sted: '',
    rolle: '',
  },
  // Privatmodus: kameraene som slutter å ta opp (enhets-ID-er; tom = alle UniFi-kameraer som ikke står ute)
  privat: {
    kameraer: [],
  },
  // Søppeltømming: [{ navn, dato: 'YYYY-MM-DD' (en kjent hentedag), hver: dager mellom }]
  soppel: [],
  // Lading: batteristørrelse (kWh), laderens effekt (kW), ladegrense uten Tesla (%), og sammenligningen med diesel
  lading: {
    kapasitet: 75,
    effekt: 11,
    grense: 80,
    kwh_per_mil: 1.8,
    liter_per_mil: 0.6,
    dieselpris: 21, // egen pris (brukes når dieselpris_auto er av, eller til SSB har svart)
    // 1.4.0: dieselbilen det sammenlignes med ('a6_2011_20tdi' | 'a6_2011_30tdi' | 'egen' → diesel_navn, liter_per_mil, tank),
    // dieselpris fra SSB (månedssnitt) og pris per kWh på hurtiglader
    diesel_bil: 'a6_2011_20tdi',
    diesel_navn: '',
    tank: 65,
    dieselpris_auto: true,
    hurtigpris: 4.5,
  },
  // Enhetsforbruk (1.5.0): Norgespris (energidelen, kr/kWh inkl. mva) og overstyringer per enhet
  // overstyr: [{ id, kategori, kurs: 'K3', amp: 16, skjul }]
  forbruk: {
    norgespris: 0.5,
    overstyr: [],
  },
  // Vannforbruk (1.6.0): vannmåleren ('' = finn selv), pris per m³ (vann + avløp, 0 = ikke vis kroner) og dagsmål (liter)
  vann: {
    maaler: '',
    pris_m3: 0,
    mal: 400,
    // 1.6.1: enhetene per rolle (tom liste = finn selv fra navn/sone)
    sensorer: { bad: [], wc: [], kjokken: [], vaskerom: [], fukt: [], vaskemaskin: [], oppvaskmaskin: [], vanning: [] },
  },
  // iCal-kalendere (1.4.0): [{ id, navn, url, farge }]. Lenkene blir på Homey.
  kalendere: [],
  // Sonarr og Radarr (kalenderen i KI MSH). Adresse på hjemmenettet + API-nøkkel; tom = av.
  // UniFi Protect (1.7.0): vert (IP/navn på UniFi-boksen) + lokal bruker. Passordet går aldri ut av Homey.
  protect: {
    vert: '',
    bruker: '',
    passord: '',
  },
  arr: {
    sonarr_url: '',
    sonarr_key: '',
    radarr_url: '',
    radarr_key: '',
  },
};

// Versjon 2 (1.3.1): nattmodus gjør ingenting før brukeren har valgt det. Eldre oppsett der
// nattmodus-valgene står urørt på de gamle standardene (23:30 / alle sover / slukk alt lys / pause alt)
// skrus av, siden de ble lagret med resten av innstillingene uten at brukeren valgte dem.
function migrate(raw) {
  if (!isObj(raw) || raw.v >= 2) return raw;
  const cfg = { ...raw, v: 2 };
  const on = raw.auto_on, act = raw.on_actions;
  if (!isObj(on) || ((on.time === undefined || on.time === '23:30') && (on.sleep === undefined || on.sleep === true))) {
    cfg.auto_on = { ...(isObj(on) ? on : {}), time: '', sleep: false };
  }
  const empty = (a) => !Array.isArray(a) || !a.length;
  if (!isObj(act) || ((act.lights === undefined || act.lights === true) && (act.media === undefined || act.media === true) && empty(act.zones) && empty(act.exclude))) {
    cfg.on_actions = { ...(isObj(act) ? act : {}), lights: false, media: false };
  }
  return cfg;
}

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

function merge(cfg, base = DEFAULTS) {
  const out = base === DEFAULTS ? { v: 2 } : {};
  for (const [k, v] of Object.entries(base)) {
    const c = cfg && cfg[k];
    if (isObj(v)) out[k] = merge(isObj(c) ? c : {}, v);
    else if (Array.isArray(v)) out[k] = Array.isArray(c) ? c.slice() : v.slice();
    else out[k] = c === undefined ? v : c;
  }
  return out;
}

// «HH:MM» → minutter etter midnatt, null hvis tom/ugyldig
function minOf(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

module.exports = { DEFAULTS, merge, migrate, minOf, hhmm };
