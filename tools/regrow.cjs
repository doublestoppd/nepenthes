const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto('http://localhost:5173/?worker=0');
  await p.waitForFunction('window.__ready', null, { timeout: 90000 });
  await p.getByText('Watch it grow').first().click();
  await p.waitForTimeout(800);
  const raw = await p.evaluate(() => { const f = JSON.parse(localStorage.getItem('nepenthes.save.v1')); delete f.world; f.plant.time = 30; return JSON.stringify(f); });
  await ctx.addInitScript((raw) => { if (!sessionStorage.getItem('done')) { sessionStorage.setItem('done', '1'); localStorage.setItem('nepenthes.save.v1', raw); } }, raw);
  await p.goto('http://localhost:5173/?worker=0');
  await p.waitForFunction('window.__ready', null, { timeout: 90000 });
  for (let i = 0; i < 60; i++) { await p.waitForTimeout(500); const t = await p.evaluate(() => document.querySelector('.toast')?.textContent ?? null); if (t) { console.log('toast:', t); break; } }
  console.log(JSON.stringify(await p.evaluate(() => ({ time: +window.game.plant.time.toFixed(1), nodes: window.game.plant.axes[0].nodes.length, world: JSON.parse(localStorage.getItem('nepenthes.save.v1')).world }))));
  await p.screenshot({ path: process.argv[2] });
  await b.close();
})();
