// Stills of the plant at both levels of detail, and a zoom across the threshold.
const { chromium } = require('playwright');
const out = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const shot = async (name, q, w = 780, h = 1000) => {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    await p.goto(`http://localhost:5173/?demo=1&seed=7&day=110&hour=13${q}`);
    await p.waitForFunction('window.__ready', null, { timeout: 120000 });
    await p.waitForTimeout(9000);
    await p.screenshot({ path: `${out}/${name}.png` });
    const r = await p.evaluate(() => ({ d: window.game.stage.rig.distance, lod: window.game.stage.plant.detail, tris: window.game.stage.plant.stats.triangles }));
    console.log(name, JSON.stringify(r));
    return p;
  };
  await (await shot('lod_home_full', '&lod=0')).close();
  await (await shot('lod_home_low', '')).close();
  await (await shot('lod_mid_full', '&zoom=0.5&lod=0')).close();
  await (await shot('lod_mid_low', '&zoom=0.5&lod=1')).close();
  const p = await shot('lod_close_auto', '&zoom=0.22&cy=0.45');
  await p.close();
  // live: start far, wheel in, see the level change and the meshes follow
  const q = await shot('lod_live_far', '', 500, 700);
  for (let i = 0; i < 14; i++) { await q.mouse.move(250, 350); await q.mouse.wheel(0, -300); await q.waitForTimeout(300); }
  await q.waitForTimeout(8000);
  console.log('after zoom in', JSON.stringify(await q.evaluate(() => ({ d: window.game.stage.rig.distance, lod: window.game.stage.plant.detail, tris: window.game.stage.plant.stats.triangles, waiting: window.game.stage.plant.stats.waiting }))));
  await q.screenshot({ path: `${out}/lod_live_near.png` });
  for (let i = 0; i < 14; i++) { await q.mouse.wheel(0, 300); await q.waitForTimeout(300); }
  await q.waitForTimeout(8000);
  console.log('after zoom out', JSON.stringify(await q.evaluate(() => ({ d: window.game.stage.rig.distance, lod: window.game.stage.plant.detail, tris: window.game.stage.plant.stats.triangles, waiting: window.game.stage.plant.stats.waiting }))));
  await b.close();
})();
