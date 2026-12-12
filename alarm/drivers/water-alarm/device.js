'use strict';

const Homey = require('homey');

// Viser om det er vannalarm nå, hvilke sensorer som melder, og lar deg kvittere varselet.
class SafetyDevice extends Homey.Device {

  async onInit() {
    this.registerCapabilityListener('button', async () => {
      this.homey.app.safety.acknowledge('water', this.getName());
    });
    await this.update(this.homey.app.safety.status().water);
  }

  async update(s) {
    const t = (k, v) => this.homey.app.t(k, v);
    const names = s.sensors.map(x => x.name).join(', ');
    const text = !s.active ? t('safety.ok') : t(s.acknowledged ? 'safety.status_ack' : 'safety.status_active', { sensors: names });
    const set = (cap, v) => (this.getCapabilityValue(cap) !== v ? this.setCapabilityValue(cap, v).catch(this.error) : null);
    await Promise.all([set('alarm_generic', s.active), set('alarm_status_text', text)]);
  }

}

module.exports = SafetyDevice;
