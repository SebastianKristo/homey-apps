'use strict';

const Homey = require('homey');

// Nattmodus-bryteren: av/på + status og neste vekketid
class NattmodusDevice extends Homey.Device {

  async onInit() {
    this.registerCapabilityListener('onoff', async (value) => {
      await this.homey.app.night.set(value, 'manual');
    });
    await this.update(this.homey.app.night.status());
  }

  async update(s) {
    const set = (cap, v) => (this.hasCapability(cap) && this.getCapabilityValue(cap) !== v ? this.setCapabilityValue(cap, v).catch(this.error) : null);
    const w = s.wake ? `${s.wake.time}${s.wake.day === 'tomorrow' ? ` (${this.homey.__('wake.tomorrow')})` : ''}` : '–';
    await Promise.all([set('onoff', s.on), set('nattmodus_status', s.text), set('nattmodus_vekking', w)]);
  }

}

module.exports = NattmodusDevice;
