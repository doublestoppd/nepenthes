// Close-ups of bare tendril tips (before a pitcher forms, or where none will): node tools/tips.cjs <out-prefix> [seed] [day]
const { chromium } = require('playwright');
(async () => {
  const [out, seed = '7', day = '60'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 700, height: 600 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const list = await page.evaluate(() => {
    // units whose tendril has a tip but no pitcher drawn yet
    const o = [];
    for (const u of window.game.stage.plant.units.values()) { const an = u.an; if (an && an.pitcherBase && !an.pitcher) { const d = Math.hypot(an.pitcherBase[0] - an.leafTip[0], an.pitcherBase[1] - an.leafTip[1], an.pitcherBase[2] - an.leafTip[2]); o.push({ kind: 'bare', dt: -d, end: an.pitcherBase }); } }
    return o.sort((a, b) => a.dt - b.dt);
  });
  console.log(list.map((x) => x.kind + ':' + x.dt.toFixed(1)).join(' '));
  let k = 0;
  for (const it of list.slice(0, 3)) {
    await page.evaluate((p) => { const r = window.game.stage.rig; window.game.follow = false; r.clampGoal = () => {}; r.minDist = 0.02; r.goal = { x: p[0], y: p[1], d: 0.06, z: p[2] }; r.cur = { ...r.goal }; }, it.end);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `shots/${out}-${k++}.png` });
  }
  await browser.close();
})();
