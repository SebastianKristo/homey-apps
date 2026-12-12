'use strict';

const Homey = require('homey');

class Driver extends Homey.Driver {

  async onPairListDevices() {
    return [{ name: this.homey.__('device.nattmodus'), data: { id: 'nattmodus' } }];
  }

}

module.exports = Driver;
