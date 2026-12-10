// Diagnostic: node tools/probe.cjs <url> <out.png> "<js evaluated in page before the shot>" [w] [h]
const { chromium } = require('playwright');
(async () => {
  const [url, out, js = '', w = '1100', h = '800'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: +w, height: +h } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(url); await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  if (js) console.log(JSON.stringify(await page.evaluate(js)));
  await page.waitForTimeout(1800);
  await page.screenshot({ path: out });
  await browser.close();
})();
