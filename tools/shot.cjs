// Usage: node tools/shot.cjs <url> <out.png> [width] [height] [waitMs] [scale]
const { chromium } = require('playwright');
(async () => {
const [url, out, w = '1400', h = '900', wait = '1500', scale = '1'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +scale });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }).catch(() => errs.push('timeout waiting for __ready'));
await page.waitForTimeout(+wait);
await page.screenshot({ path: out });
if (errs.length) console.log(errs.slice(0, 12).join('\n'));
await browser.close();
})();
