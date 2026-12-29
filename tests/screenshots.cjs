const { chromium } = require('playwright');
const { mkdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

(async () => {
  mkdirSync('docs/images', { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [label, viewport] of [
      ['desktop', { width: 1440, height: 1000 }],
      ['mobile', { width: 390, height: 844 }],
    ]) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(pathToFileURL(resolve('demo/index.html')).href);
      const dashboard = page.locator('nexus-dashboard');
      await dashboard.locator('.app').waitFor();
      await page.waitForTimeout(350);
      await dashboard.screenshot({ path: 'docs/images/' + label + '.png', animations: 'disabled' });
      const overflow = await dashboard.evaluate(el => {
        const app = el.shadowRoot.querySelector('.app');
        return app.scrollWidth > app.clientWidth + 1;
      });
      console.log(label + ': horizontal overflow = ' + overflow);
      await dashboard.locator('button[data-act="page"][data-value="lighting"]').filter({ visible: true }).first().click();
      const toggle = dashboard.locator('button[data-act="toggle"]');
      await toggle.waitFor();
      const before = await toggle.getAttribute('aria-checked');
      await toggle.click();
      assert.notEqual(await toggle.getAttribute('aria-checked'), before);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
