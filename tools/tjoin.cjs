// Close-ups of where young tendrils leave the leaf tip: node tools/tjoin.cjs <out> [seed] [day]
const { chromium } = require('playwright');
(async () => {
  const [out, seed = '7', day = '60'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 500, height: 500 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const list = await page.evaluate(() => {
    const o = [];
    for (const u of window.game.stage.plant.units.values()) { const an = u.an; if (an && an.pitcherBase) { const d = Math.hypot(an.pitcherBase[0] - an.leafTip[0], an.pitcherBase[1] - an.leafTip[1], an.pitcherBase[2] - an.leafTip[2]); o.push({ d, tip: an.leafTip, has: !!an.pitcher }); } }
    return o.sort((a, b) => a.d - b.d);
  });
  console.log(list.map((x) => x.d.toFixed(3) + (x.has ? 'p' : '')).join(' '));
  const pick = list.filter((x) => !x.has).slice(0, 4).concat(list.filter((x) => x.has).slice(0, 2));
  let k = 0;
  for (const it of pick) {
    await page.evaluate(([p, d]) => { const r = window.game.stage.rig; window.game.follow = false; r.clampGoal = () => {}; r.minDist = 0.02; r.goal = { x: p[0], y: p[1] - d * 0.15, d, z: p[2] }; r.cur = { ...r.goal }; }, [it.tip, +(process.argv[5] || 0) || Math.min(0.12, Math.max(0.035, it.d * 2.2))]);
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `shots/${out}-${k++}.png` });
  }
  await browser.close();
})();
