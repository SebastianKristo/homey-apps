'use strict';

const RingKeypadBase = require('../../lib/RingKeypadBase');

// Z-Wave Indicator Command Class (Ring Keypad V2 bruker indikatorer for lys, lyd og nedtelling)
const CC_INDICATOR = 0x87;
const INDICATOR_SET = 0x01;

const IND = {
  NOT_ARMED: 0x02,
  OK: 0x08,
  NOT_OK: 0x09,
  ARMED_HOME: 0x0A,
  ARMED_AWAY: 0x0B,
  ALARM_BURGLAR: 0x0D,
  ALARM_SMOKE: 0x0E,
  ALARM_CO: 0x0F,
  BYPASS: 0x10,
  ENTRY_DELAY: 0x11,
  EXIT_DELAY: 0x12,
  ALARM_MEDICAL: 0x13,
};
const CHIMES = {
  doublebeep: 0x60, guitarriff: 0x61, windchimes: 0x62, bingbong: 0x63, ringdoorbell: 0x64,
};
const PROP = {
  BINARY: 0x02, DURATION: 0x07, VOLUME: 0x09,
};
const ON = 0xFF;

const ALARM_INDICATOR = {
  burglar: IND.ALARM_BURGLAR, police: IND.ALARM_BURGLAR, fire: IND.ALARM_SMOKE, smoke: IND.ALARM_SMOKE, co: IND.ALARM_CO, medical: IND.ALARM_MEDICAL,
};

class RingKeypadDevice extends RingKeypadBase {

  // ---------- Det alarmen viser på tastaturet ----------

  async showState(state) {
    if (state.phase === 'exit_delay' && state.phaseEndsAt) return this.showExitDelay(Math.round((state.phaseEndsAt - Date.now()) / 1000));
    if (state.phase === 'entry_delay' && state.phaseEndsAt) return this.showEntryDelay(Math.round((state.phaseEndsAt - Date.now()) / 1000));
    if (state.phase === 'alarm') return this.showAlarm('burglar');
    if (state.mode === 'armed') return this.indicate([{ id: IND.ARMED_AWAY, prop: PROP.BINARY, value: ON }]);
    if (state.mode === 'partially_armed') return this.indicate([{ id: IND.ARMED_HOME, prop: PROP.BINARY, value: ON }]);
    return this.indicate([{ id: IND.NOT_ARMED, prop: PROP.BINARY, value: ON }]);
  }

  async showExitDelay(seconds) {
    if (seconds <= 0) return null;
    return this.indicate([{ id: IND.EXIT_DELAY, prop: PROP.DURATION, value: Math.min(255, seconds) }]);
  }

  async showEntryDelay(seconds) {
    if (seconds <= 0) return null;
    return this.indicate([{ id: IND.ENTRY_DELAY, prop: PROP.DURATION, value: Math.min(255, seconds) }]);
  }

  async showAlarm(kind = 'burglar', force = false) {
    if (!force && !this.getSetting('use_siren')) return null;
    return this.indicate([{ id: ALARM_INDICATOR[kind] || IND.ALARM_BURGLAR, prop: PROP.BINARY, value: ON }]);
  }

  async showRejected() {
    return this.indicate([{ id: IND.NOT_OK, prop: PROP.BINARY, value: ON }]);
  }

  async playChime(chime, volume = 3) {
    const v = Math.max(1, Math.min(5, volume || 3)) * 20 - 1;
    return this.indicate([{ id: CHIMES[chime] || CHIMES.doublebeep, prop: PROP.VOLUME, value: v }]);
  }

  async indicate(items) {
    if (!this.node) return null;
    const params = Buffer.from([0x00, items.length, ...items.flatMap(i => [i.id, i.prop, i.value])]);
    try {
      await this.node.sendCommand({ commandClassId: CC_INDICATOR, commandId: INDICATOR_SET, params });
    } catch (err) {
      this.error('Kunne ikke sende til tastaturet:', err.message || err);
    }
    return null;
  }

}

module.exports = RingKeypadDevice;
