'use strict';

const Homey = require('homey');

// Alarmpanel i Homey-appen: viser og endrer modus (av / hjemme / borte) og om alarmen går.
class PanelDevice extends Homey.Device {

  async onInit() {
    this.registerCapabilityListener('homealarm_state', async value => {
      await this.homey.app.engine.setMode(value, { user: this.homey.__('panel.user'), source: this.getName() });
    });
    await this.update(this.homey.app.engine.status());
  }

  statusText(s) {
    const t = (k, v) => this.homey.app.t(k, v);
    if (s.phase === 'alarm') return t('status.alarm', { sensor: s.phaseSensor ? s.phaseSensor.name : '' });
    if (s.phase === 'entry_delay') return t('status.entry_delay', { sensor: s.phaseSensor ? s.phaseSensor.name : '' });
    if (s.phase === 'exit_delay') return t('status.exit_delay', { mode: s.modeName });
    if (s.pending.length) return t('status.pending', { sensors: s.pending.map(p => p.name).join(', ') });
    if (s.bypassedNames) return t('status.bypassed', { mode: s.modeName, sensors: s.bypassedNames });
    return s.modeName;
  }

  async update(s) {
    const set = (cap, v) => (this.getCapabilityValue(cap) !== v ? this.setCapabilityValue(cap, v).catch(this.error) : null);
    // Under utgangsforsinkelse viser panelet modusen som er på vei inn
    await Promise.all([
      set('homealarm_state', s.mode),
      set('alarm_generic', s.phase === 'alarm'),
      set('alarm_status_text', this.statusText(s)),
    ]);
  }

}

module.exports = PanelDevice;
