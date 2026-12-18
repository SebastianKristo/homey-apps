'use strict';
// UniFi Protect (lib/Protect.js) mot en falsk NVR. Kjør: node test/protect.test.js
const assert = require('assert');
const Protect = require('../lib/Protect');

let n = 0; const t = async (navn, fn) => { await fn(); n += 1; console.log('  ✓', navn); };
const J = (o, h = {}) => ({ status: 200, headers: h, body: Buffer.from(JSON.stringify(o)) });

(async () => {
  await t('navn hentes bare fra ansikter og gjentas ikke', async () => {
    const face = (matchedName) => ({ type: 'face', group: { matchedName } });
    const data = Protect.form({ smartDetectTypes: ['person', 'face'], metadata: {
      detectedThumbnails: [null, face(' Ada '), face('Ada'), face('Unknown'), { type: 'face', name: 'Kim' },
        { type: 'licensePlate', group: { matchedName: 'AB12345' } }],
    } });
    assert.deepStrictEqual(data.navn, ['Ada', 'Kim']);
    assert.strictEqual(data.ansikt, true);
    assert.deepStrictEqual(Protect.form({ smartDetectTypes: ['face'] }).navn, []);
    assert.strictEqual(Protect.form({ smartDetectTypes: ['person'] }).ansikt, false);
  });
  const kall = []; let logins = 0, utlopt = false;
  const nvr = async (method, path, o) => {
    kall.push({ method, path, o });
    if (path === '/api/auth/login') {
      if (o.body.password !== 'hemmelig') return { status: 401, headers: {}, body: Buffer.from('{}') };
      logins += 1; return J({}, { 'set-cookie': ['TOKEN=abc' + logins + '; path=/; httponly'], 'x-csrf-token': 'csrf1' });
    }
    if (!/TOKEN=abc/.test((o.headers || {}).Cookie || '')) return { status: 401, headers: {}, body: Buffer.from('') };
    if (utlopt) { utlopt = false; return { status: 401, headers: {}, body: Buffer.from('') }; }
    if (path === '/proxy/protect/api/bootstrap') return J({ cameras: [{ id: 'cam1', name: 'Veranda G6 Bullet', mac: 'AABBCCDDEEFF' }, { id: 'cam2', name: 'Stue G6 Turret', mac: '112233445566' }] });
    if (path.startsWith('/proxy/protect/api/events?')) return J([
      { id: 'ev0000001', type: 'motion', camera: 'cam1', start: 1000, end: 9000, score: 62, smartDetectTypes: [] },
      { id: 'ev0000002', type: 'smartDetectZone', camera: 'cam1', start: 20000, end: 31000, score: 91, smartDetectTypes: ['person'], thumbnail: 'e-ev0000002' },
      { id: 'ev0000003', type: 'ring', camera: 'cam1', start: 15000, end: 15000 }]);
    if (path === '/proxy/protect/api/events/ev0000002/thumbnail?w=480') return { status: 200, headers: { 'content-type': 'image/jpeg' }, body: Buffer.from([255, 216, 255]) };
    if (path === '/proxy/protect/api/events/ev0000002') return J({ id: 'ev0000002', camera: 'cam1', start: Date.now() - 600000, end: Date.now() - 300000 });
    if (path.startsWith('/proxy/protect/api/video/export?')) return { status: 200, headers: { 'content-type': 'video/mp4' }, body: Buffer.from('mp4data') };
    return { status: 404, headers: {}, body: Buffer.from('') };
  };
  const app = { config: { protect: { vert: 'https://192.168.1.1/', bruker: 'homey', passord: 'hemmelig' } } };
  const P = new Protect(app, { request: nvr });

  await t('vert leses fra adresse/IP', async () => { assert.strictEqual(Protect.vert('https://192.168.1.1/'), '192.168.1.1'); assert.strictEqual(Protect.vert('unifi.local:8443'), 'unifi.local:8443'); assert.strictEqual(Protect.vert('a b'), ''); });
  await t('ikke satt opp → klar() er usann', async () => { assert.strictEqual(new Protect({ config: {} }, { request: nvr }).klar(), false); assert.strictEqual(P.klar(), true); });
  await t('test logger inn og teller kameraene', async () => { const r = await P.test(); assert.strictEqual(r.kameraer, 2); assert.strictEqual(logins, 1); });
  await t('hendelser for ett kamera (navn), nyeste først, med type og score', async () => {
    const r = await P.hendelser({ kamera: 'veranda g6 bullet', timer: 24 });
    assert.strictEqual(r.kamera.id, 'cam1');
    assert.deepStrictEqual(r.hendelser.map((e) => e.type), ['person', 'ring', 'motion']);
    assert.strictEqual(r.hendelser[0].score, 91); assert.strictEqual(r.hendelser[0].kamera_navn, 'Veranda G6 Bullet');
    const q = kall.filter((k) => k.path.includes('/events?')).pop().path;
    assert.ok(/cameras=cam1/.test(q) && /types=ring/.test(q) && /orderDirection=DESC/.test(q));
  });
  await t('kameraet finnes også fra MAC', async () => { assert.strictEqual((await P.finn('aa:bb:cc:dd:ee:ff')).id, 'cam1'); assert.strictEqual(await P.finn('finnes ikke'), null); });
  await t('ukjent kamera gir tom liste (aldri alle kameraene)', async () => { assert.deepStrictEqual((await P.hendelser({ kamera: 'Garasje' })).hendelser, []); });
  await t('miniatyr som data-URL, mellomlagret', async () => {
    const a = await P.miniatyr('ev0000002'); assert.ok(a.bilde.startsWith('data:image/jpeg;base64,'));
    const f = kall.length; await P.miniatyr('ev0000002'); assert.strictEqual(kall.length, f);
  });
  await t('klipp: maks 45 s, lav oppløsning, som data-URL', async () => {
    const r = await P.klipp('ev0000002'); assert.ok(r.video.startsWith('data:video/mp4;base64,'));
    const q = kall.filter((k) => k.path.includes('/video/export?')).pop().path, m = /start=(\d+)&end=(\d+)/.exec(q);
    assert.ok(/camera=cam1/.test(q) && /channel=2/.test(q) && Number(m[2]) - Number(m[1]) <= 45000);
  });
  await t('utløpt økt → logger inn på nytt én gang', async () => { utlopt = true; const f = logins; await P.hendelser({}); assert.strictEqual(logins, f + 1); });
  await t('feil passord gir tydelig feil', async () => {
    const X = new Protect({ config: { protect: { vert: '192.168.1.1', bruker: 'homey', passord: 'feil' } } }, { request: nvr });
    await assert.rejects(() => X.test(), /brukernavn eller passord/);
  });
  await t('ugyldig hendelses-id avvises', async () => { await assert.rejects(() => P.miniatyr('../../x'), /id/); });
  console.log(`\n${n} tester OK`);
})().catch((e) => { console.error(e); process.exit(1); });
