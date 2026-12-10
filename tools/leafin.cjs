// A vine leaf through its first days: node tools/leafin.cjs <out> [seed]
const { chromium } = require('playwright');
(async () => {
  const [out, seed = '7'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 420 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  const load = async (day) => { await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day.toFixed(3)}&hour=13`); await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }); await page.waitForTimeout(700); };
  await load(75);
  const it = await page.evaluate(() => { const ax = window.game.plant.axes[0]; const n = ax.nodes[22]; return { born: n.leaf.bornAt, grow: n.leaf.growDays, pos: n.pos }; });
  console.log(JSON.stringify(it));
  let k = 0;
  for (const o of [-0.05, 0.02, 0.15, 0.4, 0.8, 1.5, 3, 6]) {
    await load(it.born + o);
    await page.evaluate((p) => { const r = window.game.stage.rig; window.game.follow = false; r.clampGoal = () => {}; r.minDist = 0.02; r.goal = { x: p[0], y: p[1] + 0.01, d: 0.1, z: p[2] }; r.cur = { ...r.goal }; }, it.pos);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `shots/${out}-${k++}.png` });
  }
  await browser.close();
})();
