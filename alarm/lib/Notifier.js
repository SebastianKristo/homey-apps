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

  // Sender et varsel. Returnerer hva som gikk bra/feilet, slik at testknappen kan vise det.
  async notify(category, text) {
    const cfg = this.app.config.notify;
    const result = { timeline: null, push: null };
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
        result.push = await this.push(text);
      } catch (err) {
        result.push = { ok: false, error: err.message || String(err) };
        this.reportError('Push', result.push.error);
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

  async findPushCard() {
    if (this.pushCard) return this.pushCard;
    const cards = Object.values(await this.api.flow.getFlowCardActions());
    this.pushCard = cards.find(c => /(^|:)push_text$/.test(c.id) && /mobile/.test(`${c.uri || ''} ${c.id}`))
      || cards.find(c => /mobile/.test(`${c.uri || ''} ${c.id}`) && /push/.test(c.id) && !/image/.test(c.id))
      || null;
    if (!this.pushCard) throw new Error('Fant ikke Homey sitt push-kort');
    this.app.log(`Push-kort: uri=${this.pushCard.uri} id=${this.pushCard.id}`);
    return this.pushCard;
  }

  async users() {
    const all = Object.values(await this.api.users.getUsers()).filter(u => u.enabled !== false);
    const chosen = this.app.config.notify.users || [];
    const list = chosen.length ? all.filter(u => chosen.includes(u.id)) : all;
    if (!list.length) throw new Error('Ingen brukere å sende push til');
    return list;
  }

  async push(text) {
    const card = await this.findPushCard();
    const users = await this.users();
    const results = await Promise.allSettled(users.map(u => this.pushTo(card, u, text)));
    const failed = results.map((r, i) => (r.status === 'rejected' ? `${users[i].name}: ${r.reason && r.reason.message}` : null)).filter(Boolean);
    const sent = users.filter((u, i) => results[i].status === 'fulfilled').map(u => u.name);
    if (failed.length) this.reportError('Push', failed.join('; '));
    return { ok: failed.length === 0, sent, failed };
  }

  // Ulike Homey-versjoner vil ha kort-ID og bruker-argument i litt ulik form.
  // Første variant som virker huskes.
  async pushTo(card, u, text) {
    const shortId = String(card.id).split(':').pop();
    const uri = card.uri || 'homey:manager:mobile';
    const users = [
      { id: u.id, athomId: u.athomId, name: u.name, image: u.avatar || undefined },
      { id: u.athomId, name: u.name, image: u.avatar || undefined },
    ];
    const variants = [];
    for (const id of [...new Set([card.id, shortId])]) {
      for (let ui = 0; ui < users.length; ui++) variants.push({ id, ui });
    }
    if (this.pushVariant) variants.unshift(this.pushVariant);
    let lastErr;
    for (const v of variants) {
      try {
        await this.api.flow.runFlowCardAction({ uri, id: v.id, args: { user: users[v.ui], text } });
        if (!this.pushVariant || this.pushVariant.id !== v.id || this.pushVariant.ui !== v.ui) {
          this.pushVariant = v;
          this.app.log(`Push virker med id=${v.id}, brukerform ${v.ui}`);
        }
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Ukjent feil');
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
