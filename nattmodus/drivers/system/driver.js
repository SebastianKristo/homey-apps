'use strict';

const Homey = require('homey');

class Driver extends Homey.Driver {

  async onPairListDevices() {
    return [{ name: this.homey.__('device.system'), data: { id: 'system' } }];
  }

}

module.exports = Driver;
