'use strict';

module.exports = {
  async getStatus({ homey }) { return homey.app.getStatus(); },
  async setNight({ homey, body }) {
    const b = body || {};
    const on = b.on === 'toggle' || b.toggle ? !homey.app.night.state.on : !!b.on;
    return homey.app.night.set(on, b.source || 'app');
  },
  async setConfig({ homey, body }) {
    return homey.app.saveConfig({ ...homey.app.config, ...((body && body.config) || {}) });
  },
  async getZones({ homey }) { return homey.app.listZones(); },
  async getSystem({ homey }) { return homey.app.system.data; },
};
