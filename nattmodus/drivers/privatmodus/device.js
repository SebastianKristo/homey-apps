'use strict';

const Homey = require('homey');

// Privatmodus-bryteren: innendørs kameraer slutter å ta opp
class PrivatDevice extends Homey.Device {

  async onInit() {
    this.registerCapabilityListener('onoff', async (value) => { await this.homey.app.privat.set(value, 'manual'); });
    await this.update(this.homey.app.privat.state);
  }

  async update(s) {
    if (this.getCapabilityValue('onoff') !== !!s.on) await this.setCapabilityValue('onoff', !!s.on).catch(this.error);
  }

}

module.exports = PrivatDevice;
