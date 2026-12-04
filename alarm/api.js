'use strict';

module.exports = {
  async getStatus({ homey }) { return homey.app.getStatus(); },
  async getDevices({ homey }) { return homey.app.listDevices(); },
  async setMode({ homey, body }) {
    return homey.app.engine.setMode(body.mode, { user: homey.__('panel.user'), source: 'Innstillinger' });
  },
  async stopAlarm({ homey }) { return homey.app.engine.stopAlarm(); },
  async testPrivacy({ homey, body }) { return homey.app.testPrivacy(!!(body && body.enabled)); },
  async testNotify({ homey }) {
    return homey.app.notifier.notify('test', homey.app.t('notify.test'));
  },
};
