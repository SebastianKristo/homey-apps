'use strict';

const Homey = require('homey');

// Homey-systemet som sensorer
const MAP = { cpu: 'system_cpu', memory: 'system_memory', storage: 'system_storage', uptime: 'system_uptime', offline: 'system_offline', devices: 'system_devices', version: 'system_version' };

class SystemDevice extends Homey.Device {

  async onInit() {
    await this.update(this.homey.app.system.data);
  }

  async update(d) {
    await Promise.all(Object.entries(MAP).map(([k, cap]) => {
      const v = d && d[k] != null ? d[k] : null;
      if (v == null || !this.hasCapability(cap) || this.getCapabilityValue(cap) === v) return null;
      return this.setCapabilityValue(cap, v).catch(this.error);
    }));
  }

}

module.exports = SystemDevice;
