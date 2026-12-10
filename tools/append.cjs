// Grow at top speed, pause, then compare the picture with one where the settled meshes are rebuilt from nothing.
const { chromium } = require('playwright');
const { PNG } = (() => { try { return require('pngjs'); } catch { return {}; } })();
(async () => {
  const out = process.argv[2] || '.';
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto('http://localhost:5173/?demo=1&seed=21&day=60&hour=13&lens=0');
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.evaluate(() => { const g = window.game; g.playing = true; g.speedIdx = 2; const pv = g.stage.plant; window.__n = { app: 0, full: 0, er: 0 }; for (const m of [pv.staticSolid, pv.staticSheet]) { const a = m.append.bind(m), s = m.set.bind(m), e = m.erase.bind(m); m.append = (x) => { const r = a(x); if (r) window.__n.app++; return r; }; m.set = (x) => { window.__n.full++; return s(x); }; m.erase = (x) => { window.__n.er++; return e(x); }; } });
  await p.waitForTimeout(45000);
  await p.evaluate(() => { window.game.playing = false; window.game.stage.look.wind = 0; });
  await p.waitForTimeout(6000);
  const info = () => p.evaluate(() => { const pv = window.game.stage.plant; return { day: +window.game.plant.time.toFixed(2), n: window.__n, sTris: pv.staticSolid.tris + pv.staticSheet.tris, wasted: pv.staticSolid.wasted + pv.staticSheet.wasted, waiting: pv.stats.waiting }; });
  console.log('grown ', JSON.stringify(await info()));
  await p.evaluate(() => { window.game.stage.time = 100; window.game.stage.frame = ((f) => function (dt, ...a) { this.time = 100 - dt; return f.call(this, dt, ...a); })(window.game.stage.frame); });
  await p.waitForTimeout(3000);
  await p.screenshot({ path: `${out}/app_a.png` });
  await p.evaluate(() => { window.game.stage.plant.staticFull = true; });
  await p.waitForTimeout(3000);
  await p.screenshot({ path: `${out}/app_b.png` });
  console.log('remerged', JSON.stringify(await info()));
  await b.close();
})();
