// A vine leaf through its first days: node tools/leafin.cjs <out> [seed]
const { chromium } = require('playwright');
(async () => {
  const [out, seed = '7'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 420 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  const load = async (day) => { await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day.toFixed(3)}&hour=13`); await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }); await page.waitForTimeout(700); };
  await load(75);
  const it = await page.evaluate(() => { const ax = window.game.plant.axes[0]; const n = ax.nodes[22]; window.__x = 0; return { id: n.leaf.id, born: n.leaf.bornAt, grow: n.leaf.growDays, pos: n.pos }; });
  console.log(JSON.stringify(it));
  let k = 0;
  for (const o of [-0.1, 0.01, 0.05, 0.12, 0.25, 0.5, 1, 2].map((x) => x + it.grow * 0.45)) {
    await load(it.born + o);
    await page.evaluate((id) => { window.__lid = id; }, it.id); await page.evaluate((p) => { const r = window.game.stage.rig; window.game.follow = false; r.clampGoal = () => {}; r.minDist = 0.02; const u = [...window.game.stage.plant.units.entries()].find(([k]) => k === 'L' + window.__lid); const q = u ? u[1].an.leafTip : p; r.goal = { x: q[0], y: q[1] - 0.004, d: 0.045, z: q[2] }; r.cur = { ...r.goal }; }, it.pos);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `shots/${out}-${k++}.png` });
  }
  await browser.close();
})();
