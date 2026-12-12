'use strict';

const Homey = require('homey');

class SafetyDriver extends Homey.Driver {

  async onPairListDevices() {
    return [{ name: this.homey.__('safety.device_water'), data: { id: 'water-alarm' } }];
  }

}

module.exports = SafetyDriver;
