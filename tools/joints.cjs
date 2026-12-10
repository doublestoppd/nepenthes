// Close-ups of the three kinds of joint: node tools/joints.cjs <out-prefix> [seed] [day] [which leaf from top]
const { chromium } = require('playwright');
(async () => {
  const [out, seed = '21', day = '110', nth = '7'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const pts = await page.evaluate((nth) => {
    const g = window.game, st = g.plant, t = st.time;
    const leaves = [];
    for (const n of st.axes[0].nodes) { const l = n.leaf; if (l && l.tendril && l.tendril.pitcher && t > l.tendril.pitcher.openAt && t < l.tendril.pitcher.dieAt - 8) leaves.push(l); }
    const l = leaves[Math.max(0, leaves.length - nth)];
    const spot = g.stage.plant.spots.get(l.tendril.pitcher.id);
    return { node: l.anchor, tip: l.tendril.pts[0], base: spot.base };
  }, +nth);
  let k = 0;
  for (const [name, p, d] of [['node', pts.node, 0.11], ['tip', pts.tip, 0.07], ['base', pts.base, 0.07]]) {
    await page.evaluate(([p, d]) => { const r = window.game.stage.rig; window.game.follow = false; r.clampGoal = () => {}; r.minDist = 0.02; r.focusBox = { minX: -9, maxX: 9, minY: -9, maxY: 9 }; r.bounds = { minX: -9, maxX: 9, minY: -9, maxY: 9 }; r.goal = { x: p[0], y: p[1], d, z: p[2] }; r.cur = { ...r.goal }; }, [p, d]);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `shots/${out}-${k++}-${name}.png` });
  }
  await browser.close();
})();
