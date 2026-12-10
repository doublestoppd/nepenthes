// Usage: node tools/wet.cjs <url> <out.png>  — the same view dry and just misted, side by side files out.png / out-wet.png
const { chromium } = require('playwright');
(async () => {
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.waitForTimeout(3000);
await page.screenshot({ path: out });
await page.evaluate(() => { window.game.stage.wet = 1; });
await page.waitForTimeout(1500);
await page.screenshot({ path: out.replace('.png', '-wet.png') });
await browser.close();
})();
