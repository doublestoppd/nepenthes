// A new vine leaf and its tip, day by day: node tools/spike.cjs <out> [seed] [node]
const { chromium } = require('playwright');
(async () => {
  const [out, seed = '7', node = '22'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 520, height: 520 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  const load = async (day) => { await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day.toFixed(3)}&hour=13&lens=0`); await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }); await page.waitForTimeout(500); };
  await load(75);
  const it = await page.evaluate((k) => { const n = window.game.plant.axes[0].nodes[k]; return { id: n.leaf.id, born: n.leaf.bornAt, grow: n.leaf.growDays, pos: n.pos, td: n.leaf.tendril ? { startAt: n.leaf.tendril.startAt, growDays: n.leaf.tendril.growDays } : null }; }, +node);
  console.log(JSON.stringify(it));
  let k = 0;
  for (const f of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1.1, 1.4]) {
    await load(it.born + it.grow * f);
    await page.evaluate(([id, p]) => { const g = window.game, r = g.stage.rig; g.playing = false; g.stage.look.wind = 0; g.follow = false; r.clampGoal = () => {}; r.minDist = 0.02; const u = [...g.stage.plant.units.entries()].find(([key]) => key === 'L' + id); const q = u ? u[1].an.leafTip : p; const mid = [(q[0] + p[0]) / 2, (q[1] + p[1]) / 2, (q[2] + p[2]) / 2]; const d = Math.max(0.05, 3.2 * Math.hypot(q[0] - p[0], q[1] - p[1])); r.goal = { x: mid[0], y: mid[1], d, z: mid[2] }; r.cur = { ...r.goal }; }, [it.id, it.pos]);
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `shots/${out}-${k++}.png` });
  }
  await browser.close();
  require('child_process').execFileSync('python3', ['-c', `
from PIL import Image
im=Image.new('RGB',(2080,1040))
for k in range(8): im.paste(Image.open('shots/${out}-%d.png'%k),((k%4)*520,(k//4)*520))
im.save('shots/${out}.png')`]);
})();
