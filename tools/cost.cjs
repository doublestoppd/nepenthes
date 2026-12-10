const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await p.goto('http://localhost:5173/?demo=1&seed=21&day=120&hour=13');
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  const m = () => p.evaluate(async () => { await new Promise((r) => setTimeout(r, 2500)); const s = window.game.stage, i = s.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, fps: +s.fps.toFixed(2), maxDist: +s.rig.maxDist().toFixed(2) }; });
  console.log('with forest', JSON.stringify(await m()));
  await p.evaluate(() => { window.game.stage.forest.group.visible = false; });
  console.log('plant only ', JSON.stringify(await m()));
  await b.close();
})();
