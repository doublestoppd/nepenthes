// Watch a stem with nothing to climb fall over while the plant grows live.
const { chromium } = require('playwright');
const out = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 700, height: 600 }, deviceScaleFactor: 1 });
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto('http://localhost:5173/?demo=1&seed=7&hour=13&support=0&day=58&lens=0&zoom=1&cy=0.3&yaw=60&pitch=12');
  await p.waitForFunction('window.__ready', null, { timeout: 180000 });
  await p.waitForTimeout(4000);
  await p.evaluate(() => { const g = window.game; g.follow = false; g.speedIdx = 2; g.playing = true; });
  let shot = 0, worst = 0;
  for (let i = 0; i < 60; i++) {
    await p.waitForTimeout(2000);
    const s = await p.evaluate(() => { const g = window.game, pv = g.stage.plant; const m = g.plant.axes[0]; return { day: +g.plant.time.toFixed(1), top: +Math.max(...m.nodes.map((n) => n.pos[1])).toFixed(2), waiting: pv.stats.waiting, rebuilt: pv.stats.rebuilt, dyn: pv.stats.dynamicUnits, units: pv.stats.units }; });
    worst = Math.max(worst, s.waiting); if (i % 10 === 0) console.log(JSON.stringify(s));
    if (s.day >= 62 + shot * 5 && shot < 6) { await p.screenshot({ path: `${out}/topple_${shot}.png` }); console.log('shot', shot, JSON.stringify(s)); shot++; }
    if (s.day > 90) break;
  }
  console.log('worst waiting', worst, 'errors', errs.join(' | '));
  await b.close();
})();
