'use strict';

const { minOf, hhmm } = require('./config');

const TICK_MS = 30 * 1000;
const WINDOW_MIN = 5; // klokkeslett-regler slår til innen 5 min etter tiden (om Homey var opptatt)
const LOG_SIZE = 40;

/**
 * Nattmodus-motoren: tilstanden (på/av + når + hvorfor), automatikken og handlingene ved leggetid.
 *
 * Automatisk på:  klokkeslett · alle som er hjemme sover
 * Automatisk av:  vekketid (hverdag/helg) · noen som er hjemme våkner (etter tidligst-tiden) · alle har dratt
 * Ved på:         slukk lys (hele huset eller valgte soner, unntatt valgte enheter) · pause media · Hjemmealarm-modus
 * Ved av:         Hjemmealarm-modus
 *
 * Klokkeslett-reglene kjører bare én gang per dag, så et manuelt valg etter tiden blir stående.
 */
class Night {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    const s = this.homey.settings.get('state') || {};
    this.state = { on: !!s.on, since: s.since || null, source: s.source || null };
    this.fired = this.homey.settings.get('fired') || {};
    this.logLines = this.homey.settings.get('log') || [];
    this.users = [];
    this.prev = null; // forrige brukerbilde { allAsleep, anyHome, asleep: { id: bool } }
    this.timer = null;
  }

  get cfg() { return this.app.config; }

  start() {
    this.tick().catch(this.app.error);
    this.timer = this.homey.setInterval(() => this.tick().catch(this.app.error), TICK_MS);
  }

  log(msg) {
    this.logLines = [{ t: Date.now(), msg }, ...this.logLines].slice(0, LOG_SIZE);
    this.homey.settings.set('log', this.logLines);
    this.app.log(msg);
  }

  // Lokal tid i Homeys tidssone
  now() {
    const tz = this.homey.clock.getTimezone();
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' })
      .formatToParts(new Date()).map((x) => [x.type, x.value]));
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
    return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), wd, weekend: wd === 0 || wd === 6 };
  }

  wakeFor(weekend) { return minOf(weekend ? this.cfg.auto_off.weekend : this.cfg.auto_off.weekday); }

  // Neste vekketid: i dag hvis den ikke har vært, ellers i morgen (helg/hverdag etter dagen)
  nextWake() {
    const n = this.now();
    const today = this.wakeFor(n.weekend);
    if (today != null && today > n.min) return { time: hhmm(today), day: 'today' };
    const tw = (n.wd + 1) % 7, tm = this.wakeFor(tw === 0 || tw === 6);
    return tm == null ? null : { time: hhmm(tm), day: 'tomorrow' };
  }

  // Engangsregel per dag: true første gang innen vinduet etter tiden
  once(key, t, n) {
    const m = minOf(t);
    if (m == null || n.min < m || n.min >= m + WINDOW_MIN) return false;
    if (this.fired[key] === n.date) return false;
    this.fired[key] = n.date;
    this.homey.settings.set('fired', this.fired);
    return true;
  }

  async loadUsers() {
    try {
      const list = Object.values(await this.app.api.users.getUsers());
      this.users = list.filter((u) => u && u.enabled !== false && u.present !== undefined)
        .map((u) => ({ id: u.id, name: u.name, present: u.present === true, asleep: u.asleep === true }));
    } catch (err) {
      this.app.error('Kunne ikke lese brukere:', err.message || err);
    }
  }

  async tick() {
    const n = this.now(), c = this.cfg;
    await this.loadUsers();
    const home = this.users.filter((u) => u.present);
    const cur = { anyHome: home.length > 0, allAsleep: home.length > 0 && home.every((u) => u.asleep), asleep: Object.fromEntries(this.users.map((u) => [u.id, u.asleep])) };
    const prev = this.prev;
    this.prev = cur;

    if (!this.state.on) {
      if (this.once('on', c.auto_on.time, n)) return this.set(true, 'time');
      if (c.auto_on.sleep && prev && cur.allAsleep && !prev.allAsleep) return this.set(true, 'sleep');
    } else {
      const wake = n.weekend ? c.auto_off.weekend : c.auto_off.weekday;
      if (this.once('off', wake, n)) return this.set(false, 'wake_time');
      const early = minOf(c.auto_off.earliest);
      if (c.auto_off.wake && prev && (early == null || n.min >= early) && n.min < 14 * 60
        && home.some((u) => !u.asleep && prev.asleep[u.id] === true)) return this.set(false, 'woke_up');
      if (c.auto_off.away && prev && prev.anyHome && !cur.anyHome && this.users.length) return this.set(false, 'away');
    }
    this.app.refresh();
  }

  sourceText(src) { return this.homey.__(`source.${src}`) || src; }

  async set(on, source = 'manual') {
    on = !!on;
    if (on === this.state.on) { this.app.refresh(); return this.status(); }
    this.state = { on, since: new Date().toISOString(), source };
    this.homey.settings.set('state', this.state);
    const txt = this.sourceText(source);
    this.log(this.homey.__(on ? 'log.on' : 'log.off', { source: txt }) || `${on ? 'På' : 'Av'} (${txt})`);
    this.app.refresh();
    const card = this.app.triggers[on ? 'on' : 'off'];
    card.trigger({ source: txt }).catch(this.app.error);
    this.actions(on).catch((err) => this.log(`${this.homey.__('log.action_error')}: ${err.message || err}`));
    return this.status();
  }

  async actions(on) {
    const c = on ? this.cfg.on_actions : this.cfg.off_actions;
    if (on && (c.lights || c.media)) {
      const [devices, zones] = await Promise.all([this.app.api.devices.getDevices(), this.app.api.zones.getZones()]);
      const inZones = this.zoneSet(zones, c.zones);
      const excl = new Set(c.exclude || []);
      const todo = [];
      for (const d of Object.values(devices)) {
        if (!d || excl.has(d.id) || d.available === false) continue;
        if (inZones && !inZones.has(d.zone)) continue;
        const co = d.capabilitiesObj || {};
        const isLight = d.class === 'light' || d.virtualClass === 'light';
        if (c.lights && isLight && co.onoff && co.onoff.value === true && co.onoff.setable !== false) todo.push([d, 'onoff', false]);
        if (c.media && co.speaker_playing && co.speaker_playing.value === true && co.speaker_playing.setable !== false) todo.push([d, 'speaker_playing', false]);
      }
      let ok = 0;
      for (const [d, cap, val] of todo) {
        try { await d.setCapabilityValue({ capabilityId: cap, value: val }); ok++; } catch (err) { this.app.error(d.name, cap, err.message || err); }
      }
      if (todo.length) this.log(this.homey.__('log.devices', { n: ok }) || `${ok} enheter slått av`);
    }
    if (c.alarm) {
      try {
        await this.homey.api.getApiApp('no.kristo.alarm').post('/mode', { mode: c.alarm });
        this.log(this.homey.__('log.alarm', { mode: this.homey.__(`alarm.${c.alarm}`) || c.alarm }));
      } catch (err) {
        this.log(`${this.homey.__('log.alarm_error')}: ${err.message || err}`);
      }
    }
  }

  // Valgte soner + alle undersoner; null = hele huset
  zoneSet(zones, ids) {
    if (!ids || !ids.length) return null;
    const set = new Set(ids), list = Object.values(zones);
    let grew = true;
    while (grew) {
      grew = false;
      for (const z of list) if (z.parent && set.has(z.parent) && !set.has(z.id)) { set.add(z.id); grew = true; }
    }
    return set;
  }

  statusText() {
    const t = (k, v) => this.homey.__(k, v) || k;
    const at = (iso) => {
      if (!iso) return '';
      return new Intl.DateTimeFormat('en-GB', { timeZone: this.homey.clock.getTimezone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
    };
    if (this.state.on) return t('status.on', { time: at(this.state.since) });
    const on = minOf(this.cfg.auto_on.time);
    return on != null ? t('status.off_auto', { time: hhmm(on) }) : t('status.off');
  }

  status() {
    const w = this.nextWake();
    return {
      on: this.state.on,
      since: this.state.since,
      source: this.state.source,
      sourceText: this.state.source ? this.sourceText(this.state.source) : null,
      text: this.statusText(),
      wake: w,
      users: this.users,
      config: this.cfg,
      log: this.logLines.slice(0, 20),
    };
  }

}

module.exports = Night;
