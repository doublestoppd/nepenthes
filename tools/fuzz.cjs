// Close views of pitchers from slightly below, to look for stray dots round them.
const { chromium } = require('playwright');
const out = process.argv[2], extra = process.argv[3] || '', tag = process.argv[4] || 'a';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 500, height: 700 }, deviceScaleFactor: 2 });
  await p.goto(`http://localhost:5173/?demo=1&seed=7&day=110&hour=13${extra}`);
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.waitForTimeout(5000);
  const n = await p.evaluate(() => window.game.stage.plant.spots.size);
  for (const i of [0, 3, 6, 9, 12]) {
    if (i >= n) break;
    await p.evaluate((i) => { const g = window.game, s = g.stage, sp = [...s.plant.spots.values()][i]; g.follow = false; s.rig.focus({ x: sp.base[0], y: sp.base[1] - 0.03, z: sp.base[2] }, 0.07); s.rig.goal.pitch = -0.25; }, i);
    await p.waitForTimeout(5000);
    await p.screenshot({ path: `${out}/fuzz_${tag}${i}.png` });
  }
  await b.close();
})();
