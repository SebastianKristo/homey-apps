'use strict';

module.exports = {
  async getStatus({ homey }) { return homey.app.getStatus(); },
  async getDevices({ homey }) { return homey.app.listDevices(); },
  async setMode({ homey, body }) {
    return homey.app.engine.setMode(body.mode, { user: homey.__('panel.user'), source: 'Innstillinger' });
  },
  async stopAlarm({ homey }) { return homey.app.engine.stopAlarm(); },
  async testNotify({ homey }) {
    await homey.app.notifier.notify('test', homey.app.t('notify.test'));
    return { ok: true };
  },
};
