'use strict';

/**
 * Varsler: Homey-tidslinjen og Flow-kortet «Varsel sendt» (for push), pluss stillbilder fra kamera ved alarm.
 */
class Notifier {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    this.snapshotBuffer = null;
    this.snapshotImage = null;
  }

  get api() { return this.app.api; }

  async init() {
    this.snapshotImage = await this.homey.images.createImage();
    this.snapshotImage.setStream(async stream => {
      if (!this.snapshotBuffer) throw new Error('Ingen stillbilde');
      stream.end(this.snapshotBuffer);
    });
  }

  // Sender et varsel til tidslinjen og Flow-kortet «Varsel sendt» (brukes til push).
  // Apper får ikke kjøre Homeys push-kort selv («Missing Scopes»), så push går via en Flow.
  async notify(category, text) {
    const cfg = this.app.config.notify;
    const result = { timeline: null, flow: null };
    if (cfg[category] === false) return result;
    if (cfg.timeline) {
      try {
        await this.homey.notifications.createNotification({ excerpt: text });
        result.timeline = 'ok';
      } catch (err) {
        result.timeline = err.message || String(err);
        this.reportError('Tidslinje', result.timeline);
      }
    }
    if (cfg.push) {
      try {
        await this.app.triggers.notification.trigger({ text, category, alarm: category === 'alarm' });
        result.flow = 'ok';
      } catch (err) {
        result.flow = err.message || String(err);
        this.reportError('Flow', result.flow);
      }
    }
    return result;
  }

  // Feil vises i loggen på innstillingssiden (én gang per feilmelding), ikke bare i app-loggen
  reportError(kind, message) {
    this.app.error(`${kind} feilet:`, message);
    const key = `${kind}:${message}`;
    if (this.lastError === key) return;
    this.lastError = key;
    this.app.addLog(`⚠️ ${kind}-varsel feilet: ${message}`);
  }

  // Henter stillbilde fra første kamera som svarer. Returnerer et Homey-bilde for Flow-tokenet.
  async takeSnapshot() {
    const ids = this.app.config.cameras || [];
    if (!ids.length) return null;
    const [base, token] = await Promise.all([this.homey.api.getLocalUrl(), this.homey.api.getOwnerApiToken()]);
    for (const id of ids) {
      try {
        const device = await this.api.devices.getDevice({ id });
        const url = this.imageUrl(device);
        if (!url) continue;
        const res = await fetch(new URL(url, base), { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this.snapshotBuffer = Buffer.from(await res.arrayBuffer());
        await this.snapshotImage.update();
        this.app.log(`Stillbilde fra ${device.name} (${this.snapshotBuffer.length} byte)`);
        return this.snapshotImage;
      } catch (err) {
        this.app.error(`Stillbilde fra ${id} feilet:`, err.message || err);
      }
    }
    return null;
  }

  imageUrl(device) {
    const images = device.images || [];
    for (const img of images) {
      const obj = img.imageObj || img.image || img;
      if (obj && obj.url) return obj.url;
      if (obj && obj.id) return `/api/image/${obj.id}`;
    }
    return null;
  }

}

module.exports = Notifier;
