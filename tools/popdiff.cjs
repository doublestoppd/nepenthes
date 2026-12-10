// Image check for pop-in: renders a leaf just before and just after each growth event with the wind stilled, and
// reports how many pixels differ. node tools/popdiff.cjs [seed] [node]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [seed = '7', nodeK = '22'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 500, height: 500 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=80&hour=13`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  const it = await page.evaluate((k) => { const g = window.game; g.playing = false; g.stage.look.wind = 0; g.stage.plant.steps = 1e7; const n = g.plant.axes[0].nodes[k], l = n.leaf, p = l.tendril.pitcher; return { id: l.id, born: l.bornAt, grow: l.growDays, pos: n.pos, ps: p.startAt, pg: p.growDays, open: p.openAt }; }, +nodeK);
  const shot = async (t, where) => {
    await page.evaluate(([t, where, id, pos]) => {
      const g = window.game; g.replayT = t; g.replayRate = 0; g.follow = false;
      const r = g.stage.rig; r.clampGoal = () => {}; r.minDist = 0.02;
      window.__aim = () => { const u = g.stage.plant.units.get('L' + id); const an = u && u.an; const q = where === 'node' || !an ? pos : where === 'tip' ? an.leafTip : (an.pitcherBase || an.leafTip); r.goal = { x: q[0], y: q[1], d: 0.07, z: q[2] }; r.cur = { ...r.goal }; };
    }, [t, where, it.id, it.pos]);
    await page.waitForTimeout(350);
    await page.evaluate(() => window.__aim());
    await page.waitForTimeout(450);
    return await page.screenshot({ clip: { x: 60, y: 60, width: 380, height: 230 } });
  };
  const events = [['leaf born', it.born, 'node'], ['tendril starts', it.born + it.grow * 0.45, 'tip'], ['bud appears', it.ps - 0.5, 'base'], ['wings start', it.ps - 0.5 + 0.3 * (it.pg + 0.5), 'base'], ['tendril cap dropped', it.ps - 0.5 + 0.5 * (it.pg + 0.5), 'base'], ['pitcher grown', it.ps + it.pg, 'base'], ['lid opens', it.open, 'base'], ['mid-growth (control)', it.ps + it.pg * 0.37, 'base']];
  const e = 0.004;
  for (const [name, t, where] of events) {
    // aim once, at the later moment, and keep that framing for all three frames
    await shot(t + e, where);
    const hold = await page.evaluate(() => { const r = window.game.stage.rig; const g = { ...r.goal }; window.__aim = () => { r.goal = { ...g }; r.cur = { ...g }; }; return 1; });
    void hold;
    const a = await shot(t - e, where), b = await shot(t + e, where), b2 = await shot(t + e, where), c = await shot(t + 3 * e, where);
    const tag = name.replace(/\W+/g, '_');
    fs.writeFileSync(`shots/pd/${tag}.a.png`, a); fs.writeFileSync(`shots/pd/${tag}.b.png`, b); fs.writeFileSync(`shots/pd/${tag}.b2.png`, b2); fs.writeFileSync(`shots/pd/${tag}.c.png`, c);
  }
  await browser.close();
})();
