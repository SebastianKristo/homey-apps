'use strict';

const { modeKey } = require('./config');

const WRONG_CODE_LIMIT = 5;
const WRONG_CODE_WINDOW = 10 * 60 * 1000;
const LOCKOUT_MS = 60 * 1000;

// Knapper fra Ring Keypad (Entry Control) og fritekst fra Flow → modus
const BUTTONS = {
  ARM_AWAY: 'armed',
  ARM_HOME: 'partially_armed',
  DISARM_ALL: 'disarmed',
  armed: 'armed',
  partially_armed: 'partially_armed',
  disarmed: 'disarmed',
  away: 'armed',
  home: 'partially_armed',
  off: 'disarmed',
  ENTER: 'enter',
  enter: 'enter',
  CANCEL: 'cancel',
  cancel: 'cancel',
};

/**
 * Tilstandsmaskin for alarmen.
 *
 * mode:  disarmed | partially_armed (hjemme/natt) | armed (borte)
 * phase: idle | exit_delay | entry_delay | alarm
 */
class AlarmEngine {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    this.timer = null;
    this.pending = new Map(); // ubekreftede hendelser: deviceId -> { ev, at, timer }
    this.recent = new Map(); // siste bekreftede aktivitet per sensor: deviceId -> tidspunkt
    this.wrongCodes = [];
    this.lockedUntil = 0;
    const s = this.homey.settings.get('state') || {};
    this.state = {
      mode: s.mode || 'disarmed',
      phase: s.phase || 'idle',
      phaseEndsAt: s.phaseEndsAt || null,
      phaseSensor: s.phaseSensor || null,
      bypassed: s.bypassed || [],
      alarmSensors: s.alarmSensors || [],
      alarmReason: s.alarmReason || null,
      changedAt: s.changedAt || Date.now(),
      changedBy: s.changedBy || null,
    };
  }

  get config() { return this.app.config; }

  t(key, vars) { return this.app.t(key, vars); }

  save() {
    this.homey.settings.set('state', this.state);
    this.app.onStateChanged();
  }

  // Gjenopptar nedtellinger etter omstart av appen/Homey
  async restore() {
    const { phase, phaseEndsAt } = this.state;
    const left = phaseEndsAt ? phaseEndsAt - Date.now() : 0;
    this.app.log(`Gjenoppretter: ${this.state.mode}/${phase}`);
    if (phase === 'exit_delay') {
      if (left > 0) this.setTimer(left, () => this.finishArming());
      else await this.finishArming();
    } else if (phase === 'entry_delay') {
      this.setTimer(Math.max(left, 5000), () => this.triggerAlarm(this.state.phaseSensor, 'entry_delay'));
    } else if (phase === 'alarm') {
      if (left > 0) this.setTimer(left, () => this.endAlarmOutputs());
      else await this.endAlarmOutputs();
    }
    this.app.updateKeypads(this.state);
  }

  setTimer(ms, fn) {
    this.clearTimer();
    this.timer = this.homey.setTimeout(() => {
      this.timer = null;
      Promise.resolve(fn()).catch(this.app.error);
    }, ms);
  }

  clearTimer() {
    if (this.timer) this.homey.clearTimeout(this.timer);
    this.timer = null;
  }

  clearPending() {
    for (const p of this.pending.values()) this.homey.clearTimeout(p.timer);
    this.pending.clear();
    this.recent.clear();
  }

  modeName(mode = this.state.mode) {
    return this.t(`mode.${mode}`);
  }

  // ---------- Armering / deaktivering ----------

  async setMode(mode, ctx = {}) {
    if (!['disarmed', 'partially_armed', 'armed'].includes(mode)) throw new Error(`Ukjent modus: ${mode}`);
    if (mode === 'disarmed') return this.disarm(ctx);
    return this.arm(mode, ctx);
  }

  async arm(mode, ctx = {}) {
    const wasAlarm = this.state.phase === 'alarm';
    this.clearTimer();
    this.clearPending();
    if (wasAlarm) await this.app.setSirens(false);

    const key = modeKey(mode);
    const sensors = this.config.sensors;
    const open = this.app.watcher.activeSensors().filter(s => this.inMode(s.id, key));

    if (open.length && this.config.openAtArming === 'block') {
      const names = open.map(s => s.name).join(', ');
      this.app.addLog(this.t('log.arm_blocked', { mode: this.modeName(mode), sensors: names }));
      this.app.keypadsRejected();
      await this.app.notify('arming', this.t('notify.arm_blocked', { mode: this.modeName(mode), sensors: names }));
      await this.app.triggers.armingBlocked.trigger({ mode: this.modeName(mode), sensors: names }).catch(this.app.error);
      return { ok: false, reason: 'open_sensors', sensors: open };
    }

    Object.assign(this.state, {
      mode,
      phaseSensor: null,
      alarmSensors: [],
      alarmReason: null,
      bypassed: open.map(s => s.id),
      changedAt: Date.now(),
      changedBy: ctx.user || null,
    });
    this.armCtx = ctx;

    const delay = Number(this.config.exitDelay[mode]) || 0;
    if (delay > 0) {
      Object.assign(this.state, { phase: 'exit_delay', phaseEndsAt: Date.now() + delay * 1000 });
      this.save();
      this.app.addLog(this.t('log.exit_delay', { mode: this.modeName(mode), seconds: delay, user: this.who(ctx) }));
      this.app.keypadsExitDelay(delay);
      await this.app.triggers.exitDelay.trigger({ mode: this.modeName(mode), seconds: delay, user: ctx.user || '', source: ctx.source || '' }).catch(this.app.error);
      this.setTimer(delay * 1000, () => this.finishArming());
    } else {
      await this.finishArming();
    }
    return { ok: true, bypassed: open };
  }

  async finishArming() {
    const ctx = this.armCtx || { user: this.state.changedBy };
    this.armCtx = null;
    const { mode } = this.state;
    const key = modeKey(mode);
    // Sensorer som fortsatt er åpne når utgangsforsinkelsen er over, forbikobles til de lukkes
    const open = this.app.watcher.activeSensors().filter(s => this.inMode(s.id, key));
    this.state.bypassed = [...new Set([...this.state.bypassed, ...open.map(s => s.id)])];
    Object.assign(this.state, { phase: 'idle', phaseEndsAt: null });
    this.save();
    this.app.updateKeypads(this.state);

    const bypassedNames = this.namesOf(this.state.bypassed);
    const offline = this.app.watcher.offlineSensors().filter(s => this.inMode(s.id, key));
    let text = this.t('notify.armed', { mode: this.modeName(mode), user: this.who(ctx) });
    if (bypassedNames) text += ` ${this.t('notify.bypassed', { sensors: bypassedNames })}`;
    if (offline.length) text += ` ${this.t('notify.offline_at_arming', { sensors: offline.map(s => s.name).join(', ') })}`;
    const disabled = this.namesOf(this.app.disabledIds(key));
    if (disabled) text += ` ${this.t('notify.disabled_at_arming', { sensors: disabled })}`;
    this.app.addLog(text);
    await this.app.notify('arming', text);
    await this.app.triggers.armed.trigger({
      mode: this.modeName(mode), mode_id: mode, user: ctx.user || '', source: ctx.source || '', bypassed: bypassedNames,
    }).catch(this.app.error);
    await this.app.triggers.modeChanged.trigger({ mode: this.modeName(mode), mode_id: mode, user: ctx.user || '', source: ctx.source || '' }).catch(this.app.error);
  }

  async disarm(ctx = {}) {
    const { phase, mode } = this.state;
    const wasAlarm = phase === 'alarm';
    this.clearTimer();
    this.clearPending();
    if (wasAlarm) await this.app.setSirens(false);
    Object.assign(this.state, {
      mode: 'disarmed',
      phase: 'idle',
      phaseEndsAt: null,
      phaseSensor: null,
      bypassed: [],
      alarmSensors: [],
      alarmReason: null,
      changedAt: Date.now(),
      changedBy: ctx.user || null,
    });
    this.save();
    this.app.updateKeypads(this.state);
    if (mode === 'disarmed' && !wasAlarm) return { ok: true };

    const text = this.t(wasAlarm ? 'notify.disarmed_alarm' : 'notify.disarmed', { user: this.who(ctx) });
    this.app.addLog(text);
    await this.app.notify(wasAlarm ? 'alarm' : 'arming', text);
    if (wasAlarm) await this.app.triggers.alarmStopped.trigger({ user: ctx.user || '' }).catch(this.app.error);
    await this.app.triggers.disarmed.trigger({ user: ctx.user || '', source: ctx.source || '' }).catch(this.app.error);
    await this.app.triggers.modeChanged.trigger({ mode: this.modeName('disarmed'), mode_id: 'disarmed', user: ctx.user || '', source: ctx.source || '' }).catch(this.app.error);
    return { ok: true };
  }

  // Er sensoren med i denne modusen (valgt i oppsettet og ikke deaktivert fra en Flow)?
  inMode(id, key) {
    const sc = this.config.sensors[id];
    return Boolean(key && sc && sc[key] && !this.app.isDisabled(id, key));
  }

  // En sensor som aktiveres igjen mens alarmen er på og den står åpen, venter til den er rolig
  onSensorEnabled(id) {
    const key = modeKey(this.state.mode);
    if (!key || !this.inMode(id, key) || this.state.bypassed.includes(id)) return;
    if (!this.app.watcher.activeSensors().some(s => s.id === id)) return;
    this.state.bypassed.push(id);
    this.save();
  }

  who(ctx) {
    if (ctx.user && ctx.source) return `${ctx.user} (${ctx.source})`;
    return ctx.user || ctx.source || this.t('misc.unknown');
  }

  namesOf(ids) {
    const watched = this.app.watcher.watched;
    return ids.map(id => (watched.get(id) ? watched.get(id).name : null)).filter(Boolean).join(', ');
  }

  // ---------- Kode fra tastatur / Flow ----------

  async handleCode(code, button, ctx = {}) {
    code = String(code || '').trim();
    const action = BUTTONS[String(button || '').trim()] || BUTTONS[String(button || '').trim().toUpperCase()];
    if (!action || action === 'cancel') return { ok: false, reason: 'ignored' };

    if (Date.now() < this.lockedUntil) {
      this.app.keypadsRejected();
      this.app.addLog(this.t('log.locked', { source: ctx.source || '' }));
      return { ok: false, reason: 'locked' };
    }

    const user = code ? this.config.codes.find(c => String(c.pin) === code) : null;
    const { mode, phase } = this.state;

    let target = action;
    if (action === 'enter') {
      // OK-knappen med kode: deaktiver hvis armert, ellers ingenting
      if (mode === 'disarmed' && phase !== 'alarm') return { ok: false, reason: 'ignored' };
      target = 'disarmed';
    }

    // Kode kreves alltid for å deaktivere, når alarmen går eller nedtelling pågår,
    // og for armering hvis det er valgt. En feil kode avvises alltid.
    const needCode = target === 'disarmed' || phase === 'alarm' || phase === 'entry_delay' || this.config.requireCodeToArm;
    if ((code && !user) || (needCode && !user)) {
      await this.wrongCode(ctx);
      return { ok: false, reason: 'wrong_code' };
    }
    this.wrongCodes = [];

    const c = { ...ctx, user: user ? user.name : (ctx.user || '') };
    // Riktig kode + Av kvitterer også brann- og vannvarsel (stopper sirene og gjentatte varsler)
    if (user && target === 'disarmed' && this.app.safety) this.app.safety.acknowledge('any', c.user);
    if (target === mode && phase !== 'alarm' && phase !== 'entry_delay' && phase !== 'exit_delay') {
      this.app.updateKeypads(this.state); // allerede i denne modusen – bare oppdater lysene
      return { ok: true, reason: 'unchanged' };
    }
    return this.setMode(target, c);
  }

  async wrongCode(ctx) {
    const now = Date.now();
    this.wrongCodes = this.wrongCodes.filter(t => now - t < WRONG_CODE_WINDOW);
    this.wrongCodes.push(now);
    this.app.keypadsRejected();
    const attempts = this.wrongCodes.length;
    this.app.addLog(this.t('log.wrong_code', { attempts, source: ctx.source || '' }));
    await this.app.triggers.wrongCode.trigger({ attempts, source: ctx.source || '' }).catch(this.app.error);
    if (attempts >= WRONG_CODE_LIMIT) {
      this.lockedUntil = now + LOCKOUT_MS;
      this.wrongCodes = [];
      await this.app.notify('warnings', this.t('notify.wrong_codes', { attempts, source: ctx.source || '' }));
    }
  }

  // ---------- Sensorhendelser ----------

  async onActivity(ev) {
    const { mode, phase } = this.state;
    const key = modeKey(mode);
    const sc = this.config.sensors[ev.id];
    if (!key || !sc || !sc[key]) return; // avslått, eller sensoren er ikke med i denne modusen
    if (this.app.isDisabled(ev.id, key)) return; // deaktivert for denne modusen fra en Flow
    if (phase === 'exit_delay') return;
    if (this.state.bypassed.includes(ev.id)) return;

    if (!ev.suspicious) {
      this.recent.set(ev.id, Date.now());
      await this.confirmPending(ev);
    }

    if (ev.suspicious || sc.confirm) {
      const by = this.recentOther(ev.id);
      if (!by) return this.addPending(ev);
      this.app.addLog(this.t('log.confirmed', { sensor: ev.name, by }));
    }
    return this.act(ev);
  }

  onClear(ev) {
    // En forbikoblet sensor som lukkes, blir med i alarmen igjen
    if (this.state.bypassed.includes(ev.id)) {
      this.state.bypassed = this.state.bypassed.filter(id => id !== ev.id);
      this.app.addLog(this.t('log.unbypassed', { sensor: ev.name }));
      this.save();
    }
  }

  // Annen sensor med aktivitet innenfor bekreftelsesvinduet
  recentOther(id) {
    const windowMs = this.config.confirm.windowSeconds * 1000;
    const now = Date.now();
    for (const [otherId, at] of this.recent) {
      if (otherId !== id && now - at <= windowMs) {
        const w = this.app.watcher.watched.get(otherId);
        return w ? w.name : otherId;
      }
    }
    return null;
  }

  async addPending(ev) {
    if (this.pending.has(ev.id)) return;
    const windowMs = this.config.confirm.windowSeconds * 1000;
    const timer = this.homey.setTimeout(() => {
      this.pending.delete(ev.id);
      this.app.addLog(this.t('log.pending_expired', { sensor: ev.name }));
    }, windowMs);
    this.pending.set(ev.id, { ev, at: Date.now(), timer });
    const reason = this.t(`reason.${ev.suspicious || 'confirm'}`);
    const text = this.t('notify.unconfirmed', { sensor: ev.name, zone: ev.zone, reason, seconds: this.config.confirm.windowSeconds });
    this.app.addLog(text);
    await this.app.notify('warnings', text);
    await this.app.triggers.unconfirmed.trigger({ sensor: ev.name, zone: ev.zone || '', reason }).catch(this.app.error);
  }

  async confirmPending(byEv) {
    for (const [id, p] of [...this.pending]) {
      if (id === byEv.id) continue;
      this.homey.clearTimeout(p.timer);
      this.pending.delete(id);
      this.app.addLog(this.t('log.confirmed', { sensor: p.ev.name, by: byEv.name }));
      await this.act(p.ev);
    }
  }

  async act(ev) {
    const { phase, mode } = this.state;
    const sc = this.config.sensors[ev.id] || {};
    if (phase === 'alarm') {
      if (!this.state.alarmSensors.includes(ev.id)) {
        this.state.alarmSensors.push(ev.id);
        this.save();
        const text = this.t('notify.also', { sensor: ev.name, zone: ev.zone });
        this.app.addLog(text);
        await this.app.notify('alarm', text);
      }
      return;
    }
    const entry = Number(this.config.entryDelay[mode]) || 0;
    if (sc.type === 'delayed') {
      if (phase === 'entry_delay') return;
      if (entry > 0) return this.startEntryDelay(ev, entry);
      return this.triggerAlarm(ev, 'sensor');
    }
    if (sc.type === 'follower' && phase === 'entry_delay') return; // f.eks. bevegelse i gangen mens du går til tastaturet
    return this.triggerAlarm(ev, 'sensor');
  }

  async startEntryDelay(ev, seconds) {
    Object.assign(this.state, { phase: 'entry_delay', phaseEndsAt: Date.now() + seconds * 1000, phaseSensor: { id: ev.id, name: ev.name, zone: ev.zone } });
    this.save();
    this.app.keypadsEntryDelay(seconds);
    const text = this.t('notify.entry_delay', { sensor: ev.name, seconds });
    this.app.addLog(text);
    this.setTimer(seconds * 1000, () => this.triggerAlarm(this.state.phaseSensor, 'entry_delay'));
    await this.app.notify('entry', text);
    await this.app.triggers.entryDelay.trigger({ sensor: ev.name, zone: ev.zone || '', seconds }).catch(this.app.error);
  }

  async triggerAlarm(sensor, reason = 'sensor', kind = 'burglar') {
    if (this.state.phase === 'alarm') return;
    const s = sensor || { id: null, name: this.t('misc.unknown'), zone: '' };
    const duration = Math.max(10, Number(this.config.alarmDuration) || 180);
    Object.assign(this.state, {
      phase: 'alarm',
      phaseEndsAt: Date.now() + duration * 1000,
      phaseSensor: s,
      alarmSensors: s.id ? [s.id] : [],
      alarmReason: reason,
    });
    this.save();
    this.setTimer(duration * 1000, () => this.endAlarmOutputs());
    this.app.keypadsAlarm(kind);
    await this.app.setSirens(true);

    const text = reason === 'panic' || reason === 'manual'
      ? this.t('notify.alarm_manual', { reason: s.name })
      : this.t('notify.alarm', { sensor: s.name, zone: s.zone || '', mode: this.modeName() });
    this.app.addLog(text);
    // Varsel først – stillbildet kan ta noen sekunder
    await Promise.all([
      this.app.notify('alarm', text),
      this.app.triggers.alarm.trigger({ sensor: s.name, zone: s.zone || '', mode: this.modeName(), reason }).catch(this.app.error),
    ]);
    const image = await this.app.takeSnapshot().catch(err => { this.app.error('Stillbilde feilet:', err.message || err); return null; });
    if (image) await this.app.triggers.snapshot.trigger({ sensor: s.name, snapshot: image }).catch(this.app.error);
  }

  // Sirenen har gått lenge nok: slå av, men forbli armert
  async endAlarmOutputs() {
    if (this.state.phase !== 'alarm') return;
    await this.app.setSirens(false);
    const names = this.namesOf(this.state.alarmSensors);
    // Sensorer som fortsatt er åpne, forbikobles så de ikke utløser på nytt med en gang
    const key = modeKey(this.state.mode);
    const open = this.app.watcher.activeSensors().filter(s => this.inMode(s.id, key));
    Object.assign(this.state, {
      phase: 'idle', phaseEndsAt: null, phaseSensor: null, bypassed: [...new Set([...this.state.bypassed, ...open.map(s => s.id)])],
    });
    this.save();
    this.app.updateKeypads(this.state);
    const text = this.t('notify.alarm_timeout', { minutes: Math.round(this.config.alarmDuration / 60), sensors: names || '-', mode: this.modeName() });
    this.app.addLog(text);
    await this.app.notify('alarm', text);
    await this.app.triggers.alarmStopped.trigger({ user: '' }).catch(this.app.error);
  }

  // Stopper sirenen uten å deaktivere (f.eks. fra Flow)
  async stopAlarm() {
    this.clearTimer();
    return this.endAlarmOutputs();
  }

  async panic(kind, ctx = {}) {
    if (!this.config.panic) return;
    const label = this.t(`panic.${kind}`);
    this.app.addLog(this.t('log.panic', { kind: label, source: ctx.source || '' }));
    await this.app.triggers.panic.trigger({ kind: label, source: ctx.source || '' }).catch(this.app.error);
    return this.triggerAlarm({ id: null, name: label, zone: ctx.source || '' }, 'panic', kind);
  }

  status() {
    return {
      ...this.state,
      modeName: this.modeName(),
      bypassedNames: this.namesOf(this.state.bypassed),
      pending: [...this.pending.values()].map(p => ({ id: p.ev.id, name: p.ev.name, at: p.at, reason: p.ev.suspicious || 'confirm' })),
      lockedUntil: this.lockedUntil > Date.now() ? this.lockedUntil : null,
      disabled: this.app.disabledList(),
    };
  }

}

module.exports = AlarmEngine;
