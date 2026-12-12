'use strict';

const Homey = require('homey');

// Opphold-enheten: hvem som er her nå, netter og opphold i år, neste planlagte opphold og neste episode/film
class OppholdDevice extends Homey.Device {

  async onInit() {
    await this.update(this.homey.app.oppholdStatus());
  }

  async update(s) {
    const set = (cap, v) => (v != null && this.hasCapability(cap) && this.getCapabilityValue(cap) !== v ? this.setCapabilityValue(cap, v).catch(this.error) : null);
    await Promise.all([set('opphold_her', s.her), set('opphold_hvem', s.hvem), set('opphold_netter', s.netter), set('opphold_besok', s.besok), set('opphold_neste', s.neste), set('arr_neste', s.arr)]);
  }

}

module.exports = OppholdDevice;
