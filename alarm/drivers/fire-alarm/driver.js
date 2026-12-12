'use strict';

const Homey = require('homey');

class SafetyDriver extends Homey.Driver {

  async onPairListDevices() {
    return [{ name: this.homey.__('safety.device_fire'), data: { id: 'fire-alarm' } }];
  }

}

module.exports = SafetyDriver;
