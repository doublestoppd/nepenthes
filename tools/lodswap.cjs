// After a zoom across the detail threshold: is what is drawn the same as a clean rebuild?
const { chromium } = require('playwright');
const out = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 500, height: 700 }, deviceScaleFactor: 1 });
  await p.goto(`http://localhost:5173/?demo=1&seed=7&day=110&hour=13&lens=0${process.argv[3] || ''}`);
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.waitForTimeout(6000);
  for (let i = 0; i < 14; i++) { await p.mouse.move(250, 350); await p.mouse.wheel(0, -300); await p.waitForTimeout(300); }
  await p.waitForTimeout(9000);
  const info = () => p.evaluate(() => { const pv = window.game.stage.plant; let low = 0, n = 0, sum = 0, inS = 0; for (const u of pv.units.values()) { n++; if (u.sig[0] === 'b') low++; if (u.inStatic) inS++; sum += (u.solid ? u.solid.indexCount : 0) + (u.sheet ? u.sheet.indexCount : 0); } return { detail: pv.detail, units: n, lowSig: low, inStatic: inS, unitTris: sum / 3, shown: pv.stats.triangles, wasted: pv.staticSolid.wasted + pv.staticSheet.wasted }; });
  console.log('after zoom', JSON.stringify(await info()));
  await p.screenshot({ path: `${out}/swap_a.png` });
  await p.evaluate(() => { window.game.stage.plant.staticFull = true; });
  await p.waitForTimeout(4000);
  console.log('remerged  ', JSON.stringify(await info()));
  await p.screenshot({ path: `${out}/swap_b.png` });
  await p.evaluate(() => { const pv = window.game.stage.plant; pv.reset(); });
  await p.waitForTimeout(9000);
  console.log('reset     ', JSON.stringify(await info()));
  await p.screenshot({ path: `${out}/swap_c.png` });
  await b.close();
})();
