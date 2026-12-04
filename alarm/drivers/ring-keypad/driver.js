'use strict';

const { ZwaveDriver } = require('homey-zwavedriver');

class RingKeypadDriver extends ZwaveDriver {

  async onInit() {
    this.homey.flow.getActionCard('keypad_chime')
      .registerRunListener(({ device, chime, volume }) => device.playChime(chime, Number(volume)));
    this.homey.flow.getActionCard('keypad_siren')
      .registerRunListener(({ device, kind }) => device.showAlarm(kind, true));
    this.homey.flow.getActionCard('keypad_refresh')
      .registerRunListener(({ device }) => device.showState(this.homey.app.engine.state));
  }

}

module.exports = RingKeypadDriver;
