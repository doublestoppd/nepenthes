// A pitcher's last days: node tools/death.cjs <out> [seed] [nth]
const { chromium } = require('playwright');
(async () => {
  const [out, seed = '7', nth = '0'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 420 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=130&hour=13`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  const list = await page.evaluate(() => { const g = window.game; g.playing = false; g.stage.look.wind = 0; const o = []; for (const ax of g.plant.axes) for (const n of ax.nodes) { const l = n.leaf, p = l && l.tendril && l.tendril.pitcher; if (p && l.shedAt < g.plant.time - 1 && p.dieAt > 40 && p.upper === (window.__wantUpper !== false)) o.push({ id: l.id, die: p.dieAt, shed: l.shedAt, base: p.frame.o, h: p.shape.height, upper: p.upper }); } return o; });
  console.log(list.length, 'candidates');
  const it = list[+nth % list.length];
  console.log(JSON.stringify(it));
  const fallAt = Math.min(it.shed - 0.4, it.die + 9.4);
  const times = [it.die - 1, it.die + 3, it.die + 6, fallAt - 0.05, fallAt + 0.08, fallAt + 0.18, fallAt + 0.28, it.shed - 0.3, it.shed - 0.1, it.shed + 0.05];
  let k = 0;
  for (const t of times) {
    await page.evaluate(([t, p, d]) => { const g = window.game; g.replayT = t; g.replayRate = 0; g.follow = false; const r = g.stage.rig; r.clampGoal = () => {}; r.minDist = 0.02; r.goal = { x: p[0], y: p[1] + d * 0.1, d, z: p[2] }; r.cur = { ...r.goal }; }, [t, it.base, Math.max(0.16, it.h * 3.2)]);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `shots/${out}-${k++}.png` });
  }
  await browser.close();
})();
