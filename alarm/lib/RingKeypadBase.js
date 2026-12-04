'use strict';

const { ZwaveDevice } = require('homey-zwavedriver');

const EMERGENCY = { POLICE: 'police', FIRE: 'fire', ALERT_MEDICAL: 'medical' };

/**
 * Felles for Ring Keypad 1. og 2. gen: koder og knapper (Entry Control), sabotasje og batteri.
 * Underklassene bestemmer hvordan modus, nedtelling og sirene vises (Indicator-kommandoer).
 */
class RingKeypadBase extends ZwaveDevice {

  async onNodeInit() {
    this.registerCapability('measure_battery', 'BATTERY');
    this.lastEntry = { key: '', at: 0 };

    this.registerReportListener('ENTRY_CONTROL', 'ENTRY_CONTROL_NOTIFICATION', report => {
      this.onEntryControl(report).catch(this.error);
    });

    this.registerReportListener('NOTIFICATION', 'NOTIFICATION_REPORT', report => {
      const type = report['Notification Type'];
      const event = report['Event (Parsed)'] || report.Event;
      if (type === 'Home Security') {
        if (event === 3 || /tamper/i.test(String(event))) this.setTamper(true);
        else if (event === 0 || /idle|inactive/i.test(String(event))) this.setTamper(false);
      } else if (type === 'Power Management') {
        if (event === 2 || /disconnected/i.test(String(event))) {
          this.log('Strømmen til tastaturet er borte');
          if (this.getSetting('power_tamper')) this.setTamper(true);
        } else if (event === 3 || /reconnected/i.test(String(event))) {
          this.setTamper(false);
        }
      }
    });

    await this.onKeypadInit();
    // Vis riktig modus på tastaturet med en gang
    this.homey.setTimeout(() => this.showState(this.homey.app.engine.state).catch(this.error), 3000);
    this.log(`${this.constructor.name} "${this.getName()}" klar`);
  }

  async onKeypadInit() {}

  setTamper(on) {
    if (this.getCapabilityValue('alarm_tamper') === on) return;
    this.setCapabilityValue('alarm_tamper', on).catch(this.error);
    if (on) {
      const text = this.homey.app.t('notify.tamper', { sensor: this.getName(), zone: '' });
      this.homey.app.addLog(text);
      this.homey.app.notify('warnings', text);
    }
  }

  async onEntryControl(report) {
    const type = report['Event Type'];
    if (!type || type === 'CACHING' || type === 'CACHED_KEYS') return;
    const code = report['Event Data Length'] > 0 && report['Event Data'] ? this.decodeCode(report['Event Data']) : '';

    // Tastaturet kan sende samme melding flere ganger ved dårlig dekning
    const key = `${type}:${code}`;
    if (key === this.lastEntry.key && Date.now() - this.lastEntry.at < 1500) return;
    this.lastEntry = { key, at: Date.now() };

    const ctx = { source: this.getName(), keypad: this.getData().id };
    this.log(`Tastatur: ${type}${code ? ' med kode' : ''}`);
    this.homey.app.addLog(this.homey.app.t('log.keypad', { source: this.getName(), button: type }));

    if (EMERGENCY[type]) {
      await this.homey.app.engine.panic(EMERGENCY[type], ctx);
      return;
    }
    await this.homey.app.engine.handleCode(code, type, ctx);
  }

  decodeCode(data) {
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data.data || data);
    return bytes.toString('ascii').replace(/[^0-9A-Za-z*#]/g, '');
  }

  // Disse overstyres per generasjon
  async showState(state) {}

  async showExitDelay(seconds) {}

  async showEntryDelay(seconds) {}

  async showAlarm(kind, force) {}

  async showRejected() {}

  async playChime(chime, volume) {}

}

module.exports = RingKeypadBase;
