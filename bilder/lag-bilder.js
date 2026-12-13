'use strict';

/**
 * Tegner appbildene til App Store (assets/images i hver app) fra SVG-ene i denne mappen.
 * Homey krever et bilde som viser appen i bruk, ikke bare ikonet på en farget flate.
 * Trenger Playwright med Chromium: `node bilder/lag-bilder.js`. Kjøres bare når bildene endres.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const rot = path.join(__dirname, '..');
const APPER = { alarm: 'alarm', 'esphome-fan': 'esphome-fan', nattmodus: 'nattmodus' };
const STORRELSER = { small: [250, 175], large: [500, 350], xlarge: [1000, 700] };

(async () => {
  const nettleser = await chromium.launch();
  for (const [fil, app] of Object.entries(APPER)) {
    const svg = fs.readFileSync(path.join(__dirname, `${fil}.svg`), 'utf8');
    for (const [navn, [bredde, hoyde]] of Object.entries(STORRELSER)) {
      const side = await nettleser.newPage({ viewport: { width: bredde, height: hoyde } });
      await side.setContent(`<style>html,body{margin:0}svg{display:block;width:${bredde}px;height:${hoyde}px}</style>${svg}`);
      await side.screenshot({ path: path.join(rot, app, 'assets', 'images', `${navn}.png`) });
      await side.close();
    }
  }
  await nettleser.close();
})();
