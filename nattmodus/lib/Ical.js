'use strict';

// iCal-kalendere (1.4.0): abonnementslenker (iCloud, Google, Outlook, skole/idrettslag …) hentes av Homey, så KI MSH
// viser dem under Kalender. Lenkene er hemmelige (alle som har dem kan lese kalenderen) og går aldri ut av Homey;
// ut går bare hendelsene.
//
// kalender(start, end) → [{ id, navn, farge, events: [{ uid, summary, start, end, allDay, location, description }] }]
//   start/end for heldagshendelser er 'YYYY-MM-DD' (end = dagen etter, som i iCal og HA), ellers ISO-tid i UTC.

const TTL = 15 * 60000;
const DAY = 86400000;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_OCC = 2000;

// Outlook/Exchange bruker Windows-navn på tidssoner
const WIN_TZ = {
  'W. Europe Standard Time': 'Europe/Oslo', 'Romance Standard Time': 'Europe/Paris', 'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw', 'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'FLE Standard Time': 'Europe/Helsinki', 'E. Europe Standard Time': 'Europe/Chisinau', 'UTC': 'UTC', 'Eastern Standard Time': 'America/New_York',
  'Pacific Standard Time': 'America/Los_Angeles', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver',
};
const DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const pad = (n) => String(n).padStart(2, '0');

const fmtCache = {};
function validTz(tz) {
  if (!tz) return null;
  tz = WIN_TZ[tz] || tz.replace(/^\/+/, '').replace(/^.*?(?=[A-Z][a-z]+\/)/, '');
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch (e) { return null; }
}
// Forskyvning (ms) mellom tidssonen og UTC ved tidspunktet t
function tzOffset(t, tz) {
  const f = fmtCache[tz] || (fmtCache[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  const p = {};
  for (const x of f.formatToParts(new Date(t))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}
// Veggklokke (y, m, d, h, mi, s) i tidssonen → UTC-ms
function wallToUtc(w, tz) {
  const g = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  if (!tz || tz === 'UTC') return g;
  let t = g - tzOffset(g, tz);
  const o2 = tzOffset(t, tz);
  if (g - o2 !== t) t = g - o2;
  return t;
}
const wallOf = (ms) => { const d = new Date(ms); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }; };
const wallMs = (w) => Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
const ymd = (w) => `${w.y}-${pad(w.m)}-${pad(w.d)}`;

// «20261224», «20261224T180000», «20261224T170000Z» → { w, allDay, utc }
function parseDate(val, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(val || '').trim());
  if (!m) return null;
  const allDay = !m[4] || params.VALUE === 'DATE';
  return { w: { y: +m[1], m: +m[2], d: +m[3], h: allDay ? 0 : +m[4], mi: allDay ? 0 : +m[5], s: allDay ? 0 : +(m[6] || 0) }, allDay, utc: !!m[7], tz: params.TZID || null };
}
// ISO 8601-varighet (DURATION:PT1H30M / P1D) → ms
function parseDur(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v || '').trim());
  if (!m) return null;
  const ms = ((+(m[2] || 0) * 7 + +(m[3] || 0)) * 86400 + +(m[4] || 0) * 3600 + +(m[5] || 0) * 60 + +(m[6] || 0)) * 1000;
  return m[1] === '-' ? -ms : ms;
}
const unesc = (s) => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

// Linjer → VEVENT-er med { NAVN: [{ v, p }] }
function parseIcs(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out = [];
  let cur = null, depth = 0;
  for (const ln of lines) {
    if (/^BEGIN:VEVENT$/i.test(ln)) { cur = {}; depth = 0; continue; }
    if (!cur) continue;
    if (/^BEGIN:/i.test(ln)) { depth++; continue; } // VALARM o.l.
    if (/^END:VEVENT$/i.test(ln)) { out.push(cur); cur = null; continue; }
    if (/^END:/i.test(ln)) { depth--; continue; }
    if (depth > 0) continue;
    const i = ln.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    if (i < 0) continue;
    const head = ln.slice(0, i).split(';'), v = ln.slice(i + 1), name = head[0].toUpperCase(), p = {};
    for (const x of head.slice(1)) { const j = x.indexOf('='); if (j > 0) p[x.slice(0, j).toUpperCase()] = x.slice(j + 1).replace(/^"|"$/g, ''); }
    (cur[name] = cur[name] || []).push({ v, p });
  }
  return out;
}
const one = (e, k) => (e[k] && e[k][0]) || null;

// RRULE → veggklokke-starttider (ms i «falsk UTC») i rekkefølge, fra og med første forekomst, til og med maxMs
function expand(rule, w0, maxMs, untilMs) {
  const R = {};
  for (const x of String(rule).split(';')) { const [k, v] = x.split('='); if (k) R[k.toUpperCase()] = v; }
  const freq = R.FREQ, iv = Math.max(1, +R.INTERVAL || 1), count = +R.COUNT || 0;
  const byday = R.BYDAY ? R.BYDAY.split(',').map((x) => { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x.trim()); return m ? { n: m[1] ? +m[1] : 0, d: DOW[m[2]] } : null; }).filter(Boolean) : [];
  const bymd = R.BYMONTHDAY ? R.BYMONTHDAY.split(',').map(Number).filter(Boolean) : [];
  const bymon = R.BYMONTH ? R.BYMONTH.split(',').map(Number).filter(Boolean) : [];
  const start = wallMs(w0), tod = (w0.h * 3600 + w0.mi * 60 + w0.s) * 1000;
  const res = [];
  const push = (ms) => { if (ms < start) return true; if (untilMs != null && ms > untilMs) return false; if (ms > maxMs) return false; res.push(ms); return !(count && res.length >= count) && res.length < MAX_OCC; };
  const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const nthDow = (y, m, n, d) => {
    if (n > 0) { const f = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); const day = 1 + ((d - f + 7) % 7) + (n - 1) * 7; return day <= dim(y, m) ? day : null; }
    const L = dim(y, m), l = new Date(Date.UTC(y, m - 1, L)).getUTCDay(); const day = L - ((l - d + 7) % 7) + (n + 1) * 7; return day >= 1 ? day : null;
  };
  const monthDays = (y, m) => {
    let days = [];
    if (byday.length) for (const b of byday) { if (b.n) { const x = nthDow(y, m, b.n, b.d); if (x) days.push(x); } else for (let d = 1; d <= dim(y, m); d++) if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === b.d) days.push(d); }
    if (bymd.length) { const md = bymd.map((x) => (x < 0 ? dim(y, m) + 1 + x : x)).filter((x) => x >= 1 && x <= dim(y, m)); days = byday.length ? days.filter((x) => md.includes(x)) : md; }
    if (!byday.length && !bymd.length) days = w0.d <= dim(y, m) ? [w0.d] : [];
    return [...new Set(days)].sort((a, b) => a - b);
  };
  let guard = 0;
  if (freq === 'DAILY') {
    for (let t = start; guard++ < 50000; t += iv * DAY) {
      const d = new Date(t);
      if (bymon.length && !bymon.includes(d.getUTCMonth() + 1)) { if (t > maxMs) break; continue; }
      if (byday.length && !byday.some((b) => b.d === d.getUTCDay())) { if (t > maxMs) break; continue; }
      if (!push(t)) break;
    }
  } else if (freq === 'WEEKLY') {
    const wkst = DOW[R.WKST] != null ? DOW[R.WKST] : 1;
    const days = byday.length ? byday.map((b) => b.d) : [new Date(start).getUTCDay()];
    const d0 = Date.UTC(w0.y, w0.m - 1, w0.d), weekStart = d0 - ((new Date(d0).getUTCDay() - wkst + 7) % 7) * DAY;
    const offs = days.map((d) => ((d - wkst + 7) % 7)).sort((a, b) => a - b);
    outer: for (let ws = weekStart; guard++ < 10000; ws += iv * 7 * DAY) {
      for (const o of offs) if (!push(ws + o * DAY + tod)) break outer;
      if (ws > maxMs) break;
    }
  } else if (freq === 'MONTHLY') {
    outer: for (let k = 0; guard++ < 5000; k += iv) {
      const mm = w0.m - 1 + k, y = w0.y + Math.floor(mm / 12), m = (mm % 12) + 1;
      if (Date.UTC(y, m - 1, 1) > maxMs) break;
      if (bymon.length && !bymon.includes(m)) continue;
      for (const d of monthDays(y, m)) if (!push(Date.UTC(y, m - 1, d) + tod)) break outer;
    }
  } else if (freq === 'YEARLY') {
    outer: for (let k = 0; guard++ < 500; k += iv) {
      const y = w0.y + k;
      if (Date.UTC(y, 0, 1) > maxMs) break;
      for (const m of bymon.length ? bymon : [w0.m]) {
        const days = byday.length || bymd.length ? monthDays(y, m) : (w0.d <= dim(y, m) ? [w0.d] : []);
        for (const d of days) if (!push(Date.UTC(y, m - 1, d) + tod)) break outer;
      }
    }
  } else res.push(start);
  return res;
}

// Hele kalenderen → hendelser i [fra, til]
function events(text, fra, til, homeTz) {
  const list = parseIcs(text), out = [], over = {};
  const def = homeTz || 'UTC';
  const toUtc = (dt) => (dt.allDay ? null : dt.utc ? wallMs(dt.w) : wallToUtc(dt.w, validTz(dt.tz) || def));
  // RECURRENCE-ID: endrede eller avlyste forekomster av en gjentakelse
  for (const e of list) {
    const rid = one(e, 'RECURRENCE-ID'), uid = one(e, 'UID');
    if (!rid || !uid) continue;
    const d = parseDate(rid.v, rid.p);
    if (!d) continue;
    (over[uid.v] = over[uid.v] || {})[d.allDay ? ymd(d.w) : String(toUtc(d))] = e;
  }
  const add = (e, sMs, eMs, allDay, sW, eW) => {
    if (one(e, 'STATUS') && /CANCELLED/i.test(one(e, 'STATUS').v)) return;
    const s0 = allDay ? Date.UTC(sW.y, sW.m - 1, sW.d) : sMs, e0 = allDay ? Date.UTC(eW.y, eW.m - 1, eW.d) : eMs;
    if (e0 <= fra - (allDay ? DAY : 0) || s0 >= til + (allDay ? DAY : 0)) return;
    const sum = one(e, 'SUMMARY'), loc = one(e, 'LOCATION'), desc = one(e, 'DESCRIPTION'), uid = one(e, 'UID');
    out.push({
      uid: uid ? uid.v : '', summary: unesc(sum && sum.v) || '–', allDay,
      start: allDay ? ymd(sW) : new Date(sMs).toISOString(), end: allDay ? ymd(eW) : new Date(eMs).toISOString(),
      location: unesc(loc && loc.v), description: unesc(desc && desc.v).slice(0, 500),
    });
  };
  for (const e of list) {
    if (one(e, 'RECURRENCE-ID')) continue;
    const ds = one(e, 'DTSTART');
    const st = ds && parseDate(ds.v, ds.p);
    if (!st) continue;
    const de = one(e, 'DTEND'), du = one(e, 'DURATION');
    const en = de && parseDate(de.v, de.p);
    const tz = st.utc ? 'UTC' : validTz(st.tz) || def;
    // varighet i veggklokke (heldag) eller ms
    let durMs;
    if (en) durMs = st.allDay ? wallMs(en.w) - wallMs(st.w) : toUtc(en) - toUtc(st);
    else if (du) durMs = parseDur(du.v);
    if (durMs == null || durMs < 0) durMs = st.allDay ? DAY : 0;
    const uid = one(e, 'UID'), ov = (uid && over[uid.v]) || {};
    const ex = new Set();
    for (const x of e.EXDATE || []) for (const v of x.v.split(',')) { const d = parseDate(v, x.p); if (d) ex.add(d.allDay || st.allDay ? ymd(d.w) : String(d.utc ? wallMs(d.w) : wallToUtc(d.w, validTz(d.tz) || tz))); }
    const rr = one(e, 'RRULE');
    if (!rr) {
      const sMs = toUtc(st);
      add(e, sMs, sMs + durMs, st.allDay, st.w, wallOf(wallMs(st.w) + durMs));
      continue;
    }
    let untilMs = null;
    const um = /UNTIL=([0-9TZ]+)/i.exec(rr.v);
    if (um) { const u = parseDate(um[1], {}); if (u) untilMs = u.utc ? wallMs(wallOf(wallMs(u.w) + tzOffset(wallMs(u.w), tz))) : wallMs(u.w) + (u.allDay ? DAY - 1 : 0); }
    // veggklokke-grense: til + én dag slingring for tidssoner
    const maxWall = til + 2 * DAY;
    for (const wms of expand(rr.v, st.w, maxWall, untilMs)) {
      const w = wallOf(wms);
      const sMs = st.allDay ? null : wallToUtc(w, tz);
      const key = st.allDay ? ymd(w) : String(sMs);
      if (ex.has(key)) continue;
      const o = ov[key];
      if (o) {
        const os = parseDate((one(o, 'DTSTART') || {}).v, (one(o, 'DTSTART') || {}).p || {});
        if (!os) continue;
        const oe = one(o, 'DTEND') && parseDate(one(o, 'DTEND').v, one(o, 'DTEND').p);
        const oS = toUtc(os);
        const oD = oe ? (os.allDay ? wallMs(oe.w) - wallMs(os.w) : toUtc(oe) - oS) : durMs;
        add(o, oS, oS + oD, os.allDay, os.w, wallOf(wallMs(os.w) + oD));
        continue;
      }
      if (st.allDay) add(e, null, null, true, w, wallOf(wms + durMs));
      else add(e, sMs, sMs + durMs, false, w, w);
    }
  }
  return out.sort((a, b) => String(a.allDay ? a.start + 'T00' : a.start).localeCompare(String(b.allDay ? b.start + 'T00' : b.start)));
}

class Ical {

  constructor(app) {
    this.app = app;
    this.cache = {}; // id → { t, text, feil }
  }

  list() { return ((this.app.config && this.app.config.kalendere) || []).filter((k) => k && k.url); }

  async hent(url) {
    const u = String(url || '').trim().replace(/^webcals?:\/\//i, 'https://');
    if (!/^https?:\/\//i.test(u)) throw new Error(this.app.homey.__('error.ical_url') || 'Ugyldig lenke');
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(u, { headers: { Accept: 'text/calendar, */*' }, signal: ctl.signal, redirect: 'follow' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      if (text.length > MAX_BYTES) throw new Error('For stor kalender');
      if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error(this.app.homey.__('error.ical_format') || 'Ikke en iCal-kalender');
      return text;
    } finally { clearTimeout(t); }
  }

  async text(k) {
    const c = this.cache[k.id];
    if (c && c.url === k.url && Date.now() - c.t < TTL) { if (c.feil) throw new Error(c.feil); return c.text; }
    try {
      const text = await this.hent(k.url);
      this.cache[k.id] = { t: Date.now(), url: k.url, text };
      return text;
    } catch (e) {
      // beholder forrige versjon hvis den finnes
      if (c && c.text) { this.cache[k.id] = { ...c, t: Date.now() - TTL + 60000 }; return c.text; }
      this.cache[k.id] = { t: Date.now(), url: k.url, feil: String(e.message || e) };
      throw e;
    }
  }

  async kalender(start, end) {
    const fra = start ? new Date(start).getTime() : Date.now() - 40 * DAY;
    const til = end ? new Date(end).getTime() : Date.now() + 62 * DAY;
    if (isNaN(fra) || isNaN(til)) throw new Error('start/end');
    const tz = this.app.homey.clock.getTimezone();
    return Promise.all(this.list().map(async (k) => {
      const base = { id: k.id, navn: k.navn || 'Kalender', farge: k.farge || '' };
      try { return { ...base, events: events(await this.text(k), fra, til, tz) }; } catch (e) { return { ...base, events: [], feil: String(e.message || e) }; }
    }));
  }

  // Test fra innstillingene: { url } (ny) eller { id } (lagret)
  async test({ url, id }) {
    const k = id ? this.list().find((x) => x.id === id) : null;
    const text = await this.hent(url && url !== '••••' ? url : k && k.url);
    const name = /^X-WR-CALNAME:(.*)$/im.exec(text.replace(/\r\n?/g, '\n'));
    const n = events(text, Date.now() - 30 * DAY, Date.now() + 365 * DAY, this.app.homey.clock.getTimezone()).length;
    return { ok: true, navn: name ? unesc(name[1]) : '', hendelser: n };
  }

  clear() { this.cache = {}; }
}

module.exports = Ical;
module.exports.events = events;
