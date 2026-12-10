// Close-ups of pitchers that are still forming: node tools/young.cjs <out-prefix> [seed] [day]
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
    const g = window.game, t = g.plant.time, o = [];
    for (const s of g.stage.plant.spots.values()) { const p = s.pitcher; if (t > p.startAt && t < p.openAt) o.push({ f: (t - p.startAt) / (p.openAt - p.startAt), base: s.base, h: p.shape.height }); }
    return o.sort((a, b) => a.f - b.f);
  });
  console.log(list.map((x) => x.f.toFixed(2)).join(' '));
  const pick = [list[0], list[Math.floor(list.length / 2)], list[list.length - 1]].filter(Boolean);
  let k = 0;
  for (const it of pick) {
    await page.evaluate(([p, d]) => { const r = window.game.stage.rig; window.game.follow = false; r.clampGoal = () => {}; r.minDist = 0.02; r.goal = { x: p[0], y: p[1] + d * 0.12, d, z: p[2] }; r.cur = { ...r.goal }; }, [it.base, Math.max(0.09, it.h * it.f * 2.2)]);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `shots/${out}-${k++}.png` });
  }
  await browser.close();
})();
