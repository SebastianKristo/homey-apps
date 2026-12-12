'use strict';

// Sonarr og Radarr: kalenderen for kommende episoder og filmer, hentet av Homey (lokalt nett), så KI MSH-appen kan
// vise den også borte fra hjemmet (via Homeys fjerntilgang). API-nøklene blir på Homey; ut går bare kalenderen.
//
// items() gir samme form som Upcoming Media-sensorene i Home Assistant (attributtet «data»), som KI MSH leser:
//   Sonarr: { title, number: 'S01E02', episode, airdate, studio, poster, fanart, summary, runtime, genres }
//   Radarr: { title, release_date, release, studio, poster, fanart, summary, runtime, rating, genres }

const TTL = 15 * 60000;
const DAY = 86400000;

const pad = (n) => String(n).padStart(2, '0');
const img = (list, type) => {
  const i = (list || []).find((x) => x && x.coverType === type);
  const u = i && (i.remoteUrl || i.url);
  return u && /^https:\/\//.test(u) ? u : '';
};

class Arr {

  constructor(app) {
    this.app = app;
    this.cache = {};
  }

  cfg() { return (this.app.config && this.app.config.arr) || {}; }

  async get(kind, path) {
    const c = this.cfg();
    const base = String(c[kind + '_url'] || '').trim().replace(/\/+$/, '');
    const key = String(c[kind + '_key'] || '').trim();
    if (!base || !key) return null;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(base + path, { headers: { 'X-Api-Key': key, Accept: 'application/json' }, signal: ctl.signal });
      if (!r.ok) throw new Error(`${kind} ${r.status}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  range(start, end) {
    const s = start ? new Date(start) : new Date(Date.now() - DAY);
    const e = end ? new Date(end) : new Date(s.getTime() + 62 * DAY);
    if (isNaN(s) || isNaN(e)) throw new Error('start/end');
    return { s: s.toISOString(), e: e.toISOString() };
  }

  async sonarr(start, end) {
    const { s, e } = this.range(start, end);
    const list = await this.get('sonarr', `/api/v3/calendar?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}&includeSeries=true&unmonitored=false`);
    if (!list) return null;
    return list.map((x) => {
      const se = x.series || {};
      return {
        title: se.title || x.title || '',
        number: `S${pad(x.seasonNumber || 0)}E${pad(x.episodeNumber || 0)}`,
        episode: x.title || '',
        airdate: x.airDateUtc || x.airDate || '',
        studio: se.network || '',
        poster: img(se.images, 'poster'),
        fanart: img(se.images, 'fanart'),
        summary: x.overview || '',
        runtime: x.runtime || se.runtime || '',
        genres: (se.genres || []).join(', '),
        downloaded: !!x.hasFile,
      };
    }).filter((x) => x.title);
  }

  async radarr(start, end) {
    const { s, e } = this.range(start, end);
    const list = await this.get('radarr', `/api/v3/calendar?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}&unmonitored=false`);
    if (!list) return null;
    const out = [];
    for (const m of list) {
      // Datoen som faller i perioden: digital, fysisk eller kino
      const d = [['digitalRelease', 'Digital'], ['physicalRelease', 'Fysisk'], ['inCinemas', 'Kino']]
        .map(([k, lab]) => ({ t: m[k], lab })).filter((x) => x.t && x.t >= s && x.t <= e).sort((a, b) => a.t.localeCompare(b.t))[0];
      if (!d) continue;
      out.push({
        title: m.title || '',
        release_date: String(d.t).slice(0, 10),
        release: d.lab,
        studio: m.studio || '',
        poster: img(m.images, 'poster'),
        fanart: img(m.images, 'fanart'),
        summary: m.overview || '',
        runtime: m.runtime || '',
        rating: (m.ratings && m.ratings.imdb && m.ratings.imdb.value) || '',
        genres: (m.genres || []).join(', '),
        downloaded: !!m.hasFile,
      });
    }
    return out.filter((x) => x.title);
  }

  // { sonarr: [...] | null, radarr: [...] | null, feil: { sonarr?, radarr? } } – null = ikke satt opp
  async kalender(start, end) {
    const key = `${start || ''}|${end || ''}`;
    const hit = this.cache[key];
    if (hit && Date.now() - hit.t < TTL) return hit.v;
    const v = { sonarr: null, radarr: null, feil: {} };
    await Promise.all(['sonarr', 'radarr'].map(async (k) => {
      try { v[k] = await this[k](start, end); } catch (e) { v.feil[k] = String(e.message || e); }
    }));
    this.cache = { [key]: { t: Date.now(), v } };
    return v;
  }

  // Tester tilkoblingen (innstillingene)
  async test(kind) {
    const st = await this.get(kind, '/api/v3/system/status');
    if (!st) throw new Error(this.app.homey.__('error.arr_missing'));
    return { ok: true, version: st.version || '' };
  }

  clear() { this.cache = {}; }

  // Flow (1.2.0): episoder/filmer som har kommet ut siden sist (én gang hver). Første kjøring merker alt som sett,
  // så kortet ikke fyrer for hele kalenderen på en gang. Husket i innstillingen «arr_sett».
  async released(now = new Date()) {
    const c = this.cfg();
    if (!(c.sonarr_url && c.sonarr_key) && !(c.radarr_url && c.radarr_key)) return [];
    const start = new Date(now.getTime() - 3 * DAY), end = new Date(now.getTime() + 14 * DAY);
    const v = { sonarr: null, radarr: null };
    await Promise.all(['sonarr', 'radarr'].map(async (k) => { try { v[k] = await this[k](start, end); } catch (e) { /* neste gang */ } }));
    const today = now.toISOString().slice(0, 10);
    const all = [
      ...(v.sonarr || []).map((x) => ({ key: `s|${x.title}|${x.number}`, at: x.airdate, ute: x.airdate && Date.parse(x.airdate) <= now.getTime(), title: x.title, episode: `${x.number}${x.episode ? ' · ' + x.episode : ''}`, type: 'series', downloaded: x.downloaded })),
      ...(v.radarr || []).map((x) => ({ key: `r|${x.title}|${x.release_date}`, at: x.release_date, ute: x.release_date && x.release_date <= today, title: x.title, episode: x.release || '', type: 'film', downloaded: x.downloaded })),
    ];
    // neste (for Opphold-enheten): første som ikke er ute ennå
    const nx = all.filter((x) => !x.ute && x.at).sort((a, b) => String(a.at).localeCompare(String(b.at)))[0];
    this.next = nx ? `${nx.title}${nx.type === 'series' ? ' ' + nx.episode.split(' · ')[0] : ''} · ${Number(String(nx.at).slice(8, 10))}.${Number(String(nx.at).slice(5, 7))}.` : '–';
    const S = this.app.homey.settings.get('arr_sett') || {};
    const seen = new Set(Array.isArray(S.keys) ? S.keys : []);
    const nye = all.filter((x) => x.ute && !seen.has(x.key));
    nye.forEach((x) => seen.add(x.key));
    if (nye.length || !S.init) this.app.homey.settings.set('arr_sett', { init: true, keys: [...seen].slice(-300) });
    return S.init ? nye : [];
  }

}

module.exports = Arr;
