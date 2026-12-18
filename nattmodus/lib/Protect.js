'use strict';

// UniFi Protect (1.7.0): hendelser, miniatyrbilder og klipp hentet rett fra Protect-API-et på hjemmenettet, så KI MSH /
// Skjold Heim kan vise dem også borte fra hjemmet (via Homeys fjerntilgang). Brukernavn og passord blir på Homey; ut går
// bare hendelseslisten, bildene og klippene. Bruker en LOKAL Protect-bruker (UniFi OS → Admins & Users → «Restrict to
// local access only», rollen «View Only» holder): hendelseshistorikk og klipp finnes ikke i API-nøkkel-API-et.
//
//   POST /api/auth/login { username, password }            → cookie (TOKEN) + x-csrf-token
//   GET  /proxy/protect/api/bootstrap                       → kameraene (id, navn, mac)
//   GET  /proxy/protect/api/events?start&end&types&cameras  → hendelser
//   GET  /proxy/protect/api/events/<id>/thumbnail           → JPEG
//   GET  /proxy/protect/api/video/export?camera&start&end   → MP4

const https = require('https');

const TYPER = ['motion', 'smartDetectZone', 'smartDetectLine', 'smartAudioDetect', 'ring'];
const MAKS_KLIPP = 12 * 1024 * 1024; // bytes – større klipp sendes ikke gjennom Homey
const MAKS_SEK = 45;

// Protect-hendelse → flat form for appen
function form(e, kam) {
  const smart = Array.isArray(e.smartDetectTypes) ? e.smartDetectTypes.filter(Boolean) : [];
  // Bare eksplisitte ansiktstreff. Bilskilt har også group.matchedName.
  const bilder = e.metadata?.detectedThumbnails;
  const ansikter = (Array.isArray(bilder) ? bilder : []).filter((b) => b?.type === 'face');
  const navn = [...new Set(ansikter.map((b) => b.group?.matchedName ?? b.name)
    .filter((v) => typeof v === 'string').map((v) => v.trim().slice(0, 100))
    .filter((v) => v && !/^(unknown|ukjent|face|ansikt|null)$/i.test(v)))];
  const type = e.type === 'ring' ? 'ring' : smart[0] || (e.type === 'smartAudioDetect' ? 'lyd' : 'motion');
  return {
    id: String(e.id), kamera: String(e.camera || ''), kamera_navn: (kam && kam.navn) || '',
    ansikt: !!ansikter.length || smart.includes('face'), navn,
    type, typer: smart, start: Number(e.start) || 0, slutt: Number(e.end) || 0,
    score: e.score != null ? Math.round(Number(e.score)) : null,
    miniatyr: !!(e.thumbnail || e.id),
  };
}

// Vertsnavn/IP fra det brukeren skrev («https://192.168.1.1/», «unifi.local:443»)
function vert(u) {
  const s = String(u || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  return /^[a-z0-9.\-:[\]]+$/i.test(s) ? s : '';
}

class Protect {

  constructor(app, { request } = {}) {
    this.app = app;
    this.sess = null; // { cookie, csrf, t }
    this.kam = null; // { t, liste }
    this.mini = new Map(); // id → { t, data }
    this._request = request || null; // tester
  }

  cfg() { return (this.app.config && this.app.config.protect) || {}; }
  klar() { const c = this.cfg(); return !!(vert(c.vert) && c.bruker && c.passord); }

  // Rå forespørsel. NVR-en har selvsignert sertifikat på hjemmenettet → sertifikatet kontrolleres ikke (bare denne verten).
  request(method, path, { body, headers, bin } = {}) {
    if (this._request) return this._request(method, path, { body, headers, bin });
    const h = vert(this.cfg().vert), [host, port] = h.split(/:(?=\d+$)/);
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    return new Promise((resolve, reject) => {
      const req = https.request({ host, port: port ? Number(port) : 443, method, path, rejectUnauthorized: false, timeout: 25000,
        headers: { Accept: bin ? '*/*' : 'application/json', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}), ...(headers || {}) } }, (res) => {
        const chunks = []; let n = 0;
        res.on('data', (c) => { n += c.length; if (bin && n > MAKS_KLIPP) { req.destroy(new Error('for stort')); return; } chunks.push(c); });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on('timeout', () => req.destroy(new Error('tidsavbrudd')));
      req.on('error', reject);
      if (data) req.write(data);
      req.end();
    });
  }

  async login() {
    const c = this.cfg();
    if (!this.klar()) throw new Error('UniFi Protect er ikke satt opp');
    const r = await this.request('POST', '/api/auth/login', { body: { username: String(c.bruker), password: String(c.passord), rememberMe: true } });
    if (r.status === 401 || r.status === 403) throw new Error('Feil brukernavn eller passord');
    if (r.status === 499 || /mfa|2fa/i.test(String(r.body).slice(0, 400))) throw new Error('Brukeren krever tofaktor – lag en lokal bruker uten');
    if (r.status < 200 || r.status >= 300) throw new Error('Innlogging feilet (' + r.status + ')');
    const sc = [].concat(r.headers['set-cookie'] || []).map((x) => String(x).split(';')[0]).filter(Boolean);
    if (!sc.length) throw new Error('Innlogging ga ingen økt');
    this.sess = { cookie: sc.join('; '), csrf: r.headers['x-updated-csrf-token'] || r.headers['x-csrf-token'] || '', t: Date.now() };
    return this.sess;
  }

  // GET med økt; logger inn på nytt én gang ved 401
  async get(path, opts = {}) {
    for (let i = 0; i < 2; i += 1) {
      const s = this.sess && Date.now() - this.sess.t < 50 * 60000 ? this.sess : await this.login();
      const r = await this.request('GET', path, { ...opts, headers: { Cookie: s.cookie, ...(s.csrf ? { 'X-CSRF-Token': s.csrf } : {}) } });
      if (r.status === 401 && i === 0) { this.sess = null; continue; }
      if (r.status < 200 || r.status >= 300) throw new Error('Protect svarte ' + r.status);
      return opts.bin ? r : JSON.parse(String(r.body) || 'null');
    }
    throw new Error('Protect avviste økten');
  }

  async kameraer() {
    if (this.kam && Date.now() - this.kam.t < 10 * 60000) return this.kam.liste;
    const b = await this.get('/proxy/protect/api/bootstrap');
    const liste = ((b && b.cameras) || []).map((c) => ({ id: String(c.id), navn: String(c.name || ''), mac: String(c.mac || '').toLowerCase(), modell: String(c.type || (c.marketName || '')) }));
    this.kam = { t: Date.now(), liste, nvr: (b && b.nvr && (b.nvr.name || b.nvr.version)) || '' };
    return liste;
  }

  // Finn kameraet fra Protect-id, MAC eller navn (Homey-enhetens navn)
  async finn(q) {
    const s = String(q || '').trim().toLowerCase();
    if (!s) return null;
    const L = await this.kameraer(), mac = s.replace(/[^0-9a-f]/g, '');
    return L.find((c) => c.id.toLowerCase() === s) || (mac.length === 12 && L.find((c) => c.mac.replace(/[^0-9a-f]/g, '') === mac)) || L.find((c) => c.navn.toLowerCase() === s) || null;
  }

  // Hendelser siste «timer» (1–168) for ett kamera (eller alle), nyeste først
  async hendelser({ kamera, timer, antall } = {}) {
    const t = Math.min(168, Math.max(1, Number(timer) || 24)), n = Math.min(200, Math.max(1, Number(antall) || 60));
    const L = await this.kameraer(), kam = kamera ? await this.finn(kamera) : null;
    if (kamera && !kam) return { kamera: null, hendelser: [] };
    const end = Date.now(), q = [`start=${end - t * 3600000}`, `end=${end}`, `limit=${n}`, 'orderDirection=DESC', ...TYPER.map((x) => 'types=' + x), ...(kam ? ['cameras=' + encodeURIComponent(kam.id)] : [])];
    const ev = await this.get('/proxy/protect/api/events?' + q.join('&'));
    const navn = Object.fromEntries(L.map((c) => [c.id, c]));
    return { kamera: kam, hendelser: (Array.isArray(ev) ? ev : []).filter((e) => e && e.id && e.start).map((e) => form(e, navn[e.camera])).sort((a, b) => b.start - a.start).slice(0, n) };
  }

  // Miniatyrbilde som data-URL (mellomlagres 30 min, maks 150 bilder)
  async miniatyr(id) {
    const k = String(id || '');
    if (!/^[a-zA-Z0-9_-]{6,80}$/.test(k)) throw new Error('id');
    const c = this.mini.get(k);
    if (c && Date.now() - c.t < 30 * 60000) return c.data;
    const r = await this.get('/proxy/protect/api/events/' + k + '/thumbnail?w=480', { bin: true });
    const data = { id: k, bilde: 'data:' + (r.headers['content-type'] || 'image/jpeg') + ';base64,' + r.body.toString('base64') };
    this.mini.set(k, { t: Date.now(), data });
    if (this.mini.size > 150) this.mini.delete(this.mini.keys().next().value);
    return data;
  }

  // Klippet for hendelsen som data-URL (MP4). Maks 45 s; en hendelse som fortsatt pågår klippes til nå.
  async klipp(id) {
    const k = String(id || '');
    if (!/^[a-zA-Z0-9_-]{6,80}$/.test(k)) throw new Error('id');
    const e = await this.get('/proxy/protect/api/events/' + k);
    if (!e || !e.camera || !e.start) throw new Error('Fant ikke hendelsen');
    const start = Number(e.start) - 2000, slutt = Math.min((Number(e.end) || Date.now()) + 2000, start + MAKS_SEK * 1000, Date.now());
    let r;
    try {
      r = await this.get(`/proxy/protect/api/video/export?camera=${encodeURIComponent(e.camera)}&start=${start}&end=${slutt}&channel=2`, { bin: true });
    } catch (er) {
      if (/for stort/.test(String(er && er.message))) throw new Error('Klippet er for stort til å sendes gjennom Homey');
      throw er;
    }
    return { id: k, start, slutt, video: 'data:video/mp4;base64,' + r.body.toString('base64'), bytes: r.body.length };
  }

  async test() {
    this.sess = null; this.kam = null;
    const L = await this.kameraer();
    return { ok: true, kameraer: L.length, navn: L.map((c) => c.navn) };
  }

  clear() { this.sess = null; this.kam = null; this.mini.clear(); }

}

module.exports = Protect;
module.exports.form = form;
module.exports.vert = vert;
