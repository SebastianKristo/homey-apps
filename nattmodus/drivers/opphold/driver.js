'use strict';

const Homey = require('homey');

class Driver extends Homey.Driver {

  async onPairListDevices() {
    return [{ name: this.homey.__('device.opphold'), data: { id: 'opphold' } }];
  }

}

module.exports = Driver;
