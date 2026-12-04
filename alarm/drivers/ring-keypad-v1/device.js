'use strict';

const RingKeypadBase = require('../../lib/RingKeypadBase');

// Ring Keypad 1. gen bruker Indicator V1: én verdi-byte.
// Lav nibble = hva, høy nibble = variant (samme verdier som Ring Security-appen bruker).
const MODE = { partially_armed: 1, armed: 2, disarmed: 3 };
const SILENT = 16; // uten talemelding
const WRONG_CODE = 8;
const AFTER_SIREN = { partially_armed: 49, armed: 50, disarmed: 51 }; // stopper sirenen og viser modus
const CHIMES = {
  doublebeep: 15, guitarriff: 31, windchimes: 47, bingbong: 63, ringdoorbell: 79,
};
const MAX_COUNTDOWN = 225; // 15 × 15 s

class RingKeypadV1Device extends RingKeypadBase {

  async onKeypadInit() {
    this.timers = [];
    this.sirenOn = false;
    // Z-Wave-innstillinger sendes bare når de endres. Send språket én gang etter sammenkobling,
    // ellers snakker tastaturet engelsk selv om innstillingen viser norsk.
    if (!this.getStoreValue('languageSent')) {
      this.homey.setTimeout(() => this.applyLanguage().catch(this.error), 5000);
    }
  }

  async applyLanguage() {
    const lang = Number(this.getSetting('language') || 8);
    await this.configurationSet({ index: 22, size: 1, signed: false }, lang);
    await this.setStoreValue('languageSent', true);
    this.log(`Språk satt til ${lang}`);
    await this.showState(this.homey.app.engine.state);
  }

  onDeleted() {
    this.cancelTimers();
  }

  cancelTimers() {
    (this.timers || []).forEach(t => this.homey.clearTimeout(t));
    this.timers = [];
  }

  later(ms, fn) {
    this.timers.push(this.homey.setTimeout(() => fn().catch(this.error), ms));
  }

  async send(value) {
    if (!this.node) return;
    try {
      await this.node.CommandClass.COMMAND_CLASS_INDICATOR.INDICATOR_SET({ Value: Buffer.from([value]) });
    } catch (err) {
      this.error('Kunne ikke sende til tastaturet:', err.message || err);
    }
  }

  async showState(state) {
    this.cancelTimers();
    const left = state.phaseEndsAt ? Math.round((state.phaseEndsAt - Date.now()) / 1000) : 0;
    if (state.phase === 'exit_delay' && left > 0) return this.countdown(left);
    if (state.phase === 'entry_delay' && left > 0) return this.countdown(left);
    if (state.phase === 'alarm') return this.showAlarm('burglar');
    if (this.sirenOn) {
      this.sirenOn = false;
      await this.send(AFTER_SIREN.disarmed);
      if (state.mode !== 'disarmed') this.later(500, () => this.send(AFTER_SIREN[state.mode]));
      return;
    }
    const voice = this.getSetting('spoken') !== false;
    await this.send((MODE[state.mode] || MODE.disarmed) + (voice ? 0 : SILENT));
  }

  async showExitDelay(seconds) {
    this.cancelTimers();
    return this.countdown(seconds);
  }

  async showEntryDelay(seconds) {
    this.cancelTimers();
    return this.countdown(seconds);
  }

  // Tastaturet kan bare telle ned i steg på 15 s (15–225 s). Lengre/skjeve tider deles opp
  // slik at nedtellingen slutter samtidig med alarmens.
  async countdown(seconds) {
    if (seconds <= 0) return;
    if (seconds > MAX_COUNTDOWN) {
      await this.send(15 * 16 + 6);
      this.later((seconds - MAX_COUNTDOWN) * 1000, () => this.countdown(MAX_COUNTDOWN));
      return;
    }
    const steps = Math.max(1, Math.floor(seconds / 15));
    const code = steps * 16 + 6;
    await this.send(code);
    const rest = seconds - steps * 15;
    if (rest > 0) this.later(rest * 1000, () => this.send(code));
  }

  async showAlarm(kind, force = false) {
    this.cancelTimers();
    if (!force && !this.getSetting('use_siren')) return;
    this.sirenOn = true;
    await this.send(Number(this.getSetting('siren_sound')) || 4);
  }

  async showRejected() {
    await this.send(WRONG_CODE);
  }

  async playChime(chime) {
    await this.send(CHIMES[chime] || CHIMES.doublebeep);
  }

}

module.exports = RingKeypadV1Device;
