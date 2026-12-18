'use strict';
// Vannmodellen (lib/Vann.js): fordeling og læring. Kjør: node test/vann.test.js
const assert = require('assert');
const { fordel, laer, nyModell, romAv, KAT } = require('../lib/Vann');

const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const nær = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} ≉ ${b}`);
let n = 0; const t = (navn, fn) => { fn(); n += 1; console.log('  ✓', navn); };

t('rom leses fra sone og navn', () => {
  assert.strictEqual(romAv('Bevegelse Badet'), 'bad');
  assert.strictEqual(romAv('Sensor Gjestetoalett'), 'wc');
  assert.strictEqual(romAv('Motion Kjøkken'), 'kjokken');
  assert.strictEqual(romAv('Stue'), null);
});

t('literne bevares alltid', () => {
  for (const [A, f, c] of [[60, { dusj_min: 6, besok: 2, vask: 2 }, {}], [300, { besok: 1, vask: 1 }, { hjemme: 2 }], [12, {}, { hjemme: 0 }], [0.4, { kjokken_min: 30 }, {}]]) {
    nær(sum(fordel(A, f, nyModell(), c).kat), A);
  }
});

t('morgendusj: det meste til dusj', () => {
  const F = fordel(70, { dusj_min: 7, besok: 1, vask: 1 }, nyModell(), { time: 7, hjemme: 2 });
  assert.ok(F.kat.dusj > 50, `dusj ${F.kat.dusj}`);
  assert.ok(F.kat.toalett > 3);
  nær(F.kat.basis_og_udefinert, 0, 1.5);
});

t('ingen hjemme og ingen spor: alt udefinert', () => {
  const F = fordel(20, {}, nyModell(), { time: 14, hjemme: 0 });
  nær(F.kat.basis_og_udefinert, 20);
});

t('hjemme uten spor: halvparten etter døgnprofilen (anslag)', () => {
  const F = fordel(60, {}, nyModell(), { time: 14, hjemme: 1 });
  nær(F.kat.basis_og_udefinert, 30);
  assert.ok(F.kat.toalett > F.kat.handvask);
  nær(F.anslag, 30);
});

t('mindre vann enn sporene sier: skaleres ned, ingenting udefinert', () => {
  const F = fordel(10, { dusj_min: 10 }, nyModell(), {});
  nær(F.kat.dusj, 10); nær(F.kat.basis_og_udefinert, 0);
});

t('mye mer vann enn sporene: sporene strekkes til taket, resten ut', () => {
  const F = fordel(200, { besok: 1, vask: 1 }, nyModell(), { hjemme: 0 });
  nær(F.kat.toalett, 12); nær(F.kat.handvask, 4); nær(F.kat.basis_og_udefinert, 184);
});

t('vaskemaskin og oppvaskmaskin fra effekt', () => {
  const F = fordel(55, { vaskemaskin_min: 60, oppvaskmaskin_min: 60 }, nyModell(), { hjemme: 1 });
  assert.ok(F.kat.vaskemaskin > 40 && F.kat.oppvaskmaskin > 4);
});

t('læring: dusjraten nærmer seg husets (12 L/min) fra 9', () => {
  const m = nyModell();
  for (let i = 0; i < 40; i++) laer(m, 12 * 8, { dusj_min: 8 }, { time: 7 });
  assert.ok(Math.abs(m.rate.dusj_min - 12) < 0.3, `rate ${m.rate.dusj_min}`);
  assert.strictEqual(m.rene.dusj_min, 40);
  assert.ok(m.profil[7].a.dusj > 0.9);
});

t('læring: spor uten vann trekker raten ned, men aldri under gulvet', () => {
  const m = nyModell();
  for (let i = 0; i < 60; i++) laer(m, 0, { kjokken_min: 30 }, { time: 18 });
  assert.strictEqual(m.rate.kjokken_min, 0.1);
});

t('læring: blandede vinduer flytter det dominerende sporet mest', () => {
  const m = nyModell(), d0 = m.rate.dusj_min, b0 = m.rate.besok;
  laer(m, 150, { dusj_min: 10, besok: 1, vask: 1 }, { time: 7 });
  assert.ok((m.rate.dusj_min - d0) / d0 > (m.rate.besok - b0) / b0);
  assert.ok(!m.rene.dusj_min);
});

t('lært døgnprofil brukes for anslaget', () => {
  const m = nyModell();
  for (let i = 0; i < 8; i++) laer(m, 80, { dusj_min: 9 }, { time: 21 });
  const F = fordel(40, {}, m, { time: 21, hjemme: 1 });
  assert.ok(F.kat.dusj > 19, `dusj ${F.kat.dusj}`);
});

t('alle kategorier finnes i svaret', () => {
  assert.deepStrictEqual(Object.keys(fordel(1, {}, nyModell(), {}).kat), KAT);
});

console.log(`\n${n} tester bestod`);

// 1.6.2: vannmåleren finnes også under appens egne kapabilitetsnavn
{
  const { maalerKap } = require('../lib/Vann');
  const d = (co) => ({ capabilitiesObj: co });
  assert.deepStrictEqual(maalerKap(d({ meter_water: { value: 12.3, units: 'm³' } })).kap, 'meter_water');
  assert.strictEqual(maalerKap(d({ measure_temperature: { value: 8, units: '°C' }, alarm_water: { value: false }, total_volume: { value: 412.3, units: 'm³', title: { en: 'Total volume' } } })).kap, 'total_volume');
  assert.strictEqual(maalerKap(d({ 'meter_water.today': { value: 0.2, units: 'm³', title: 'Water today' }, 'meter_water.total': { value: 90, units: 'm³', title: 'Total' } })).kap, 'meter_water.total');
  const l = maalerKap(d({ water_meter: { value: 51234, units: 'L', title: 'Water meter' }, water_flow: { value: 3, units: 'L/min', title: 'Water flow' } }));
  assert.strictEqual(l.kap, 'water_meter'); assert.strictEqual(l.tilL, 1);
  assert.strictEqual(maalerKap(d({ measure_temperature: { value: 8 }, alarm_water: { value: false }, measure_water: { value: 2, units: 'L/min' } })), null);
  console.log('  ✓ vannmåler under egne kapabilitetsnavn');
}
