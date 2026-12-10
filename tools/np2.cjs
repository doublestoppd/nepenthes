const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 800, height: 650 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto('http://localhost:5173/?demo=1&seed=7&day=70&hour=13');
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const info = () => page.evaluate(() => { const g = window.game, s = g.stage.plant; let drawn = 0; s.group.traverse((o) => { if (o.isMesh && o.visible) drawn += (o.geometry.drawRange.count === Infinity ? (o.geometry.index ? o.geometry.index.count : 0) : o.geometry.drawRange.count) / 3; }); return { seed: g.plant.seed, t: +g.plant.time.toFixed(1), units: s.stats.units, drawnTris: Math.round(drawn) }; });
  console.log('before', JSON.stringify(await info()));
  await page.evaluate(() => window.game.newPlant(1234));
  await page.waitForTimeout(2500);
  console.log('after', JSON.stringify(await info()));
  await page.screenshot({ path: 'shots/np2.png' });
  await browser.close();
})();
