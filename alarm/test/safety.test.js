'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SafetyCore, safetyCaps, capType } = require('../lib/Safety');

const MIN = 60000;
const kjokken = { id: 'a', name: 'Røykvarsler kjøkken', zone: 'Kjøkken', cap: 'alarm_smoke' };
const gang = { id: 'b', name: 'Røykvarsler gang', zone: 'Gang', cap: 'alarm_smoke' };

test('kapabiliteter sorteres i brann og vann', () => {
  assert.equal(capType('alarm_smoke'), 'fire');
  assert.equal(capType('alarm_co.sub'), 'fire');
  assert.equal(capType('alarm_water'), 'water');
  assert.equal(capType('alarm_contact'), null);
  assert.deepEqual(safetyCaps({ capabilities: ['alarm_smoke', 'alarm_co', 'measure_battery', 'alarm_water'] }).map(c => c.type), ['fire', 'fire', 'water']);
});

test('én hendelse per type: første sensor starter, neste legges til, siste avslutter', () => {
  const c = new SafetyCore();
  assert.deepEqual(c.set('fire', kjokken, true, 0).map(e => e.kind), ['started']);
  assert.deepEqual(c.set('fire', kjokken, true, 1000), [], 'samme verdi meldt på nytt');
  assert.deepEqual(c.set('fire', gang, true, 2000).map(e => e.kind), ['joined']);
  assert.equal(c.active('water'), false);
  assert.deepEqual(c.set('fire', kjokken, false, 3 * MIN), []);
  const slutt = c.set('fire', gang, false, 5 * MIN);
  assert.deepEqual(slutt.map(e => [e.kind, e.minutes]), [['cleared', 5]]);
  assert.equal(c.active('fire'), false);
  assert.deepEqual(c.set('fire', gang, false, 6 * MIN), [], 'rolig sensor som melder rolig');
});

test('varselet gjentas til noen kvitterer, og sirenen stilner ved kvittering', () => {
  const c = new SafetyCore();
  c.set('water', { id: 'v', name: 'Lekkasje bad', zone: 'Bad' }, true, 0);
  assert.deepEqual(c.tick(2 * MIN, 5 * MIN), []);
  assert.deepEqual(c.tick(5 * MIN, 5 * MIN).map(e => [e.kind, e.type, e.minutes]), [['repeat', 'water', 5]]);
  assert.deepEqual(c.tick(6 * MIN, 5 * MIN), []);
  assert.equal(c.sounding('water'), true);
  assert.equal(c.acknowledge('water'), true);
  assert.equal(c.acknowledge('water'), false, 'alt kvittert');
  assert.equal(c.sounding('water'), false);
  assert.equal(c.active('water'), true, 'kvittering avstiller ikke sensoren');
  assert.deepEqual(c.tick(60 * MIN, 5 * MIN), []);
  // Ny hendelse etter at den forrige er over, varsler på nytt
  c.set('water', { id: 'v' }, false, 61 * MIN);
  assert.deepEqual(c.set('water', { id: 'v', name: 'Lekkasje bad' }, true, 70 * MIN).map(e => e.kind), ['started']);
  assert.equal(c.sounding('water'), true);
  assert.equal(c.acknowledge('fire'), false, 'ingenting å kvittere');
});

test('gjentakelse kan slås av, og tilstanden overlever omstart', () => {
  const c = new SafetyCore();
  c.set('fire', kjokken, true, 0);
  assert.deepEqual(c.tick(60 * MIN, 0), []);
  const etter = new SafetyCore(JSON.parse(JSON.stringify(c.state)));
  assert.equal(etter.active('fire'), true);
  assert.deepEqual(etter.set('fire', kjokken, true, 61 * MIN), [], 'ikke ny hendelse etter omstart');
  assert.equal(etter.status().fire.sensors[0].name, 'Røykvarsler kjøkken');
});

test('sensorer som velges bort eller slettes, tas ut av hendelsen', () => {
  const c = new SafetyCore();
  c.set('fire', kjokken, true, 0);
  c.set('fire', gang, true, 0);
  assert.deepEqual(c.drop('fire', id => id === 'a', MIN), []);
  assert.deepEqual(c.drop('fire', () => false, 2 * MIN).map(e => e.kind), ['cleared']);
});
