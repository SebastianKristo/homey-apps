'use strict';

const Homey = require('homey');

class PanelDriver extends Homey.Driver {

  async onPairListDevices() {
    return [{ name: this.homey.__('panel.name'), data: { id: 'alarm-panel' } }];
  }

}

module.exports = PanelDriver;
