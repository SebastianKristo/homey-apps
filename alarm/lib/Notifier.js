'use strict';

/**
 * Varsler: Homey-tidslinjen og push direkte til valgte brukere (via Homey sitt eget
 * "Send push-varsel"-kort), pluss stillbilder fra kamera ved alarm.
 */
class Notifier {

  constructor(app) {
    this.app = app;
    this.homey = app.homey;
    this.pushCard = undefined; // undefined = ikke sett etter ennå, null = finnes ikke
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

  async notify(category, text) {
    const cfg = this.app.config.notify;
    if (cfg[category] === false) return;
    const jobs = [];
    if (cfg.timeline) jobs.push(this.homey.notifications.createNotification({ excerpt: text }));
    if (cfg.push) jobs.push(this.push(text));
    const results = await Promise.allSettled(jobs);
    results.filter(r => r.status === 'rejected').forEach(r => this.app.error('Varsel feilet:', r.reason && r.reason.message));
  }

  async findPushCard() {
    if (this.pushCard !== undefined) return this.pushCard;
    const cards = Object.values(await this.api.flow.getFlowCardActions());
    this.pushCard = cards.find(c => String(c.uri || '').endsWith('mobile') && /push_text$/.test(c.id))
      || cards.find(c => /mobile:push_text$/.test(c.id))
      || null;
    if (!this.pushCard) this.app.error('Fant ikke push-kortet i Homey – bruker bare tidslinjen');
    return this.pushCard;
  }

  async users() {
    const all = Object.values(await this.api.users.getUsers()).filter(u => u.enabled !== false && u.athomId);
    const chosen = this.app.config.notify.users || [];
    return chosen.length ? all.filter(u => chosen.includes(u.id)) : all;
  }

  async push(text) {
    const card = await this.findPushCard();
    if (!card) return;
    const users = await this.users();
    await Promise.all(users.map(async u => {
      const args = { user: { id: u.id, athomId: u.athomId, name: u.name, image: u.avatar || undefined }, text };
      try {
        await this.api.flow.runFlowCardAction({ uri: card.uri, id: card.id, args });
      } catch (err) {
        // Eldre firmware bruker kort-ID uten uri-prefiks
        const shortId = String(card.id).split(':').pop();
        if (shortId === card.id) throw err;
        await this.api.flow.runFlowCardAction({ uri: card.uri, id: shortId, args });
      }
    }));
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
