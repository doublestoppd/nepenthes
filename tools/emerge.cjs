// One pitcher through its emergence: node tools/emerge.cjs <out-prefix> [seed] [nth]
const { chromium } = require('playwright');
(async () => {
  const [out, seed = '7', nth = '0'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: +(process.argv[7] || 420), height: +(process.argv[7] || 420) } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  const load = async (day) => {
    await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day.toFixed(3)}&hour=13`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
    await page.waitForTimeout(800);
  };
  await load(70);
  const list = await page.evaluate(() => {
    const g = window.game, o = [];
    for (const s of g.stage.plant.spots.values()) { const p = s.pitcher; if (p.openAt + 4 < g.plant.time && p.startAt > 25) o.push({ row: p.row, startAt: p.startAt, growDays: p.growDays, openAt: p.openAt, base: s.base, h: p.shape.height }); }
    return o;
  });
  const it = list[+nth % list.length];
  console.log(JSON.stringify(it));
  const offs = process.argv[6] ? process.argv[6].split(',').map(Number) : [-0.6, -0.48, -0.3, 0, 0.5, 1.2, 2.5, it.growDays * 0.4, it.growDays * 0.7, it.growDays, it.openAt - it.startAt + 1, it.openAt - it.startAt + 4];
  let k = 0;
  for (const o of offs) {
    await load(it.startAt + o);
    await page.evaluate(([p0, d0, row, zoom]) => { let p = p0, d = d0; for (const s of window.game.stage.plant.spots.values()) if (s.pitcher.row === row) { p = s.base; if (zoom) d = zoom; } const r = window.game.stage.rig; window.game.follow = false; r.clampGoal = () => {}; r.minDist = 0.02; r.goal = { x: p[0], y: p[1] + d * 0.1, d, z: p[2] }; r.cur = { ...r.goal }; }, [it.base, Math.max(0.07, it.h * Math.min(1, Math.max(0, o / it.growDays)) * 2.4)]);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `shots/${out}-${String(k++).padStart(2, '0')}.png` });
  }
  await browser.close();
})();
