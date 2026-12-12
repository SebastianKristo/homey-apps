'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { merge } = require('../lib/config');
const { SafetyMonitor } = require('../lib/Safety');
const AlarmEngine = require('../lib/AlarmEngine');

// En liten etterligning av appen: nok til å kjøre motoren og brann/vann uten Homey.
function fakeApp(config = {}) {
  const store = {};
  const calls = { notify: [], triggers: [], sirens: [], keypad: [], valves: [], log: [] };
  const trig = name => ({ trigger: async (tokens, state) => { calls.triggers.push([name, tokens, state]); } });
  const app = {
    calls,
    config: merge(config),
    disabled: {},
    homey: {
      settings: { get: k => store[k], set: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); } },
      setInterval: () => 0, setTimeout: () => 0, clearTimeout: () => {},
      manifest: { id: 'no.kristo.alarm' },
    },
    t: (key, vars = {}) => `${key} ${Object.values(vars).join('|')}`,
    log: () => {}, error: e => { throw e instanceof Error ? e : new Error(String(e)); },
    addLog: m => calls.log.push(m),
    notify: async (cat, text) => { calls.notify.push([cat, text]); },
    triggers: new Proxy({}, { get: (_, name) => trig(name) }),
    keypadsAlarm: kind => calls.keypad.push(kind),
    keypadsRejected: () => {}, keypadsExitDelay: () => {}, keypadsEntryDelay: () => {},
    updateKeypads: () => calls.keypad.push('state'),
    onSafetyChanged: () => {}, onStateChanged: () => {},
    takeSnapshot: async () => null,
    burglarSiren: false,
    async setSirens(on) { this.burglarSiren = on; return this.applySirens(); },
    async applySirens() { calls.sirens.push(this.burglarSiren || this.safety.sirenWanted()); },
    isDisabled(id, key) { return Boolean(this.disabled[id] && this.disabled[id][key]); },
    disabledIds(key) { return Object.keys(this.disabled).filter(id => this.disabled[id][key]); },
    disabledList: () => [],
    api: { devices: {
      setCapabilityValue: async o => { calls.valves.push(o); },
      getDevice: async ({ id }) => ({ name: `Ventil ${id}` }),
    } },
    watcher: { watched: new Map(), active: [], activeSensors() { return this.active; }, offlineSensors: () => [] },
  };
  app.safety = new SafetyMonitor(app);
  app.engine = new AlarmEngine(app);
  return app;
}

const device = (id, caps, values = {}) => ({
  id, name: `Enhet ${id}`, zone: 'z', capabilities: caps, driverId: 'homey:app:annen:x',
  capabilitiesObj: Object.fromEntries(caps.map(c => [c, { value: values[c] ?? false }])),
  makeCapabilityInstance: () => ({ destroy() {} }),
});

test('røyk starter brannalarm med varsel, sirene og tastatur — og kvittering stopper sirenen', async () => {
  const app = fakeApp();
  const zones = { z: { name: 'Kjøkken' } };
  app.safety.sync({ r: device('r', ['alarm_smoke', 'measure_battery']), k: device('k', ['alarm_contact']) }, zones);
  await app.safety.queue;
  assert.deepEqual([...app.safety.watched.keys()], ['r'], 'bare røykvarsleren følges');
  assert.equal(app.calls.notify.length, 0);
  app.safety.sync({ r: device('r', ['alarm_smoke'], { alarm_smoke: true }) }, zones);
  await app.safety.queue;
  assert.equal(app.calls.notify.length, 1);
  assert.match(app.calls.notify[0][1], /safety_fire Enhet r\|Kjøkken/);
  assert.deepEqual(app.calls.triggers.map(t => [t[0], t[2].type]), [['safetyStarted', 'fire']]);
  assert.equal(app.calls.sirens.at(-1), true);
  assert.deepEqual(app.calls.keypad, ['smoke']);
  // Samme verdi ett minutt senere er ikke en ny hendelse
  app.safety.sync({ r: device('r', ['alarm_smoke'], { alarm_smoke: true }) }, zones);
  await app.safety.queue;
  assert.equal(app.calls.notify.length, 1);
  assert.equal(app.safety.acknowledge('any', 'Test'), true);
  assert.equal(app.calls.sirens.at(-1), false);
  app.safety.sync({ r: device('r', ['alarm_smoke'], { alarm_smoke: false }) }, zones);
  await app.safety.queue;
  assert.deepEqual(app.calls.triggers.map(t => t[0]), ['safetyStarted', 'safetyCleared']);
  assert.equal(app.safety.core.active('fire'), false);
});

test('lekkasje stenger valgte ventiler, og sensorer som er tatt ut følges ikke', async () => {
  const app = fakeApp({ safety: { water: { valves: ['v1'], exclude: ['ute'] } } });
  app.safety.sync({
    bad: device('bad', ['alarm_water'], { alarm_water: true }),
    ute: device('ute', ['alarm_water'], { alarm_water: true }),
  }, {});
  await app.safety.queue;
  assert.deepEqual([...app.safety.watched.keys()], ['bad']);
  assert.deepEqual(app.calls.valves, [{ deviceId: 'v1', capabilityId: 'onoff', value: false }]);
  assert.match(app.calls.notify[0][1], /safety_water.*safety_valves Ventil v1/);
  assert.equal(app.calls.sirens.at(-1), false, 'sirener ved lekkasje er av som standard');
  assert.deepEqual(app.calls.keypad, [], 'tastaturet har ingen vannalarm');
  // Slås vannalarm av, avsluttes hendelsen
  app.config = merge({ safety: { water: { enabled: false } } });
  app.safety.sync({ bad: device('bad', ['alarm_water'], { alarm_water: true }) }, {});
  await app.safety.queue;
  assert.equal(app.safety.core.active('water'), false);
});

test('en sensor deaktivert for Borte utløser ikke alarmen der, men gjør det i Hjemme', async () => {
  const app = fakeApp({ sensors: { d: { home: true, away: true, type: 'instant', confirm: false } }, exitDelay: { armed: 0, partially_armed: 0 } });
  app.disabled = { d: { away: true } };
  await app.engine.setMode('armed');
  await app.engine.onActivity({ id: 'd', name: 'Dør', zone: '', suspicious: null });
  assert.equal(app.engine.state.phase, 'idle');
  await app.engine.setMode('partially_armed');
  await app.engine.onActivity({ id: 'd', name: 'Dør', zone: '', suspicious: null });
  assert.equal(app.engine.state.phase, 'alarm');
  assert.equal(app.calls.sirens.at(-1), true);
});

test('riktig kode + Av kvitterer brannvarselet', async () => {
  const app = fakeApp({ codes: [{ name: 'Ola', pin: '1234' }] });
  app.safety.sync({ r: device('r', ['alarm_co'], { alarm_co: true }) }, {});
  await app.safety.queue;
  assert.deepEqual(app.calls.keypad, ['co']);
  assert.equal(app.safety.core.sounding('fire'), true);
  await app.engine.handleCode('0000', 'DISARM_ALL', { source: 'Tastatur' });
  assert.equal(app.safety.core.sounding('fire'), true, 'feil kode kvitterer ikke');
  await app.engine.handleCode('1234', 'DISARM_ALL', { source: 'Tastatur' });
  assert.equal(app.safety.core.sounding('fire'), false);
});
