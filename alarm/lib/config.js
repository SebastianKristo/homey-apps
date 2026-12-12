'use strict';

// Standardoppsett. Lagres i Homey-innstillingen "config" (settes fra innstillingssiden).
const DEFAULTS = {
  // deviceId -> { home, away, type: 'instant' | 'delayed' | 'follower', confirm }
  sensors: {},
  exitDelay: { armed: 60, partially_armed: 0 }, // sekunder fra armering til alarmen er aktiv
  entryDelay: { armed: 30, partially_armed: 30 }, // sekunder fra forsinket sensor til alarm
  alarmDuration: 180, // sekunder sirenen går før den stopper (alarmen er fortsatt armert)
  openAtArming: 'bypass', // 'bypass' = armer og ser bort fra åpne sensorer til de lukkes, 'block' = nekt armering
  dropout: {
    graceSeconds: 120, // så lenge etter at en sensor er tilbake regnes meldinger som mistenkelige
    offlineNotifyMinutes: 10, // varsle hvis en sensor er borte så lenge
  },
  confirm: { windowSeconds: 90 }, // hvor lenge en annen sensor kan bekrefte en ubekreftet hendelse
  codes: [], // { name, pin }
  requireCodeToArm: false,
  panic: true,
  cameras: [], // deviceId-er det tas stillbilde fra ved alarm
  sirens: [], // onoff-enheter som slås på ved alarm
  // UniFi Protect-kameraer med personvernmodus (svart bilde) når alarmen er av.
  // deviceId -> { home, away }: true = personvern slås av (kameraet filmer) i den modusen
  // apiKey: API-nøkkel fra Homey med Flow-tilgang, så appen kan kjøre UniFi-kortet selv
  privacy: { cameras: {}, apiKey: '' },
  // Brann og vann overvåkes uansett alarmmodus. Alle sensorer med røyk/varme/CO/vann er med, unntatt de i exclude.
  safety: {
    fire: { enabled: true, exclude: [], sirens: true },
    water: { enabled: true, exclude: [], sirens: false, valves: [] }, // valves: onoff-enheter som slås av ved lekkasje
    repeatMinutes: 5, // varselet gjentas så ofte til noen kvitterer (0 = ikke gjenta)
  },
  notify: {
    push: true, // utløs Flow-kortet «Varsel sendt»
    timeline: true,
    arming: true,
    alarm: true,
    entry: true,
    warnings: true,
    offline: true,
    battery: true,
  },
};

const MODES = ['disarmed', 'partially_armed', 'armed'];

function mergeSafety(s) {
  const c = s || {};
  const part = (d, v) => ({ ...d, ...(v || {}), exclude: Array.isArray(v && v.exclude) ? v.exclude : [] });
  const water = part(DEFAULTS.safety.water, c.water);
  water.valves = Array.isArray(c.water && c.water.valves) ? c.water.valves : [];
  const repeat = Number(c.repeatMinutes);
  return {
    fire: part(DEFAULTS.safety.fire, c.fire),
    water,
    repeatMinutes: Number.isFinite(repeat) && repeat >= 0 ? repeat : DEFAULTS.safety.repeatMinutes,
  };
}

function merge(saved) {
  const c = saved || {};
  return {
    ...DEFAULTS,
    ...c,
    sensors: { ...(c.sensors || {}) },
    exitDelay: { ...DEFAULTS.exitDelay, ...(c.exitDelay || {}) },
    entryDelay: { ...DEFAULTS.entryDelay, ...(c.entryDelay || {}) },
    dropout: { ...DEFAULTS.dropout, ...(c.dropout || {}) },
    confirm: { ...DEFAULTS.confirm, ...(c.confirm || {}) },
    notify: { ...DEFAULTS.notify, ...(c.notify || {}) },
    codes: Array.isArray(c.codes) ? c.codes : [],
    cameras: Array.isArray(c.cameras) ? c.cameras : [],
    sirens: Array.isArray(c.sirens) ? c.sirens : [],
    safety: mergeSafety(c.safety),
    privacy: {
      cameras: { ...((c.privacy && c.privacy.cameras) || {}) },
      apiKey: (c.privacy && c.privacy.apiKey) || '',
    },
  };
}

// Hvilket flagg i sensoroppsettet som gjelder for en modus
function modeKey(mode) {
  if (mode === 'armed') return 'away';
  if (mode === 'partially_armed') return 'home';
  return null;
}

module.exports = { DEFAULTS, MODES, merge, modeKey };
