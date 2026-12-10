// After growing and pausing, is anything still being rebuilt or re-sent every frame?
const { chromium } = require('playwright');
(async () => {
  const [seed = '21', day = '100', secs = '50'] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 320, height: 480 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13&lens=0`);
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.evaluate(() => {
    const g = window.game, pv = g.stage.plant, C = (window.__c = { frames: 0, rebuilt: 0, builds: 0, asked: 0, set: 0, app: 0, erase: 0, dyn: 0, looks: 0 });
    const up = pv.update.bind(pv); pv.update = (...a) => { up(...a); C.frames++; C.rebuilt += pv.stats.rebuilt; };
    const bl = g.sim.build.bind(g.sim); g.sim.build = (t, reqs, cb) => { C.builds++; C.asked += reqs.length; bl(t, reqs, cb); };
    for (const m of [pv.staticSolid, pv.staticSheet]) { const a = m.append.bind(m), s = m.set.bind(m), e = m.erase.bind(m); m.append = (x) => { const r = a(x); if (r) C.app++; return r; }; m.set = (x) => { C.set++; return s(x); }; m.erase = (x) => { C.erase++; return e(x); }; }
    for (const m of [pv.dynSolid, pv.dynSheet]) { const s = m.set.bind(m); m.set = (x) => { C.dyn++; return s(x); }; }
    const sr = pv.look.setRow.bind(pv.look); pv.look.setRow = (...a) => { C.looks++; return sr(...a); };
    g.playing = true; g.speedIdx = 2;
  });
  const snap = async (label, ms) => { await p.evaluate(() => { for (const k in window.__c) window.__c[k] = 0; }); await p.waitForTimeout(ms); console.log(label, JSON.stringify(await p.evaluate(() => ({ ...window.__c, day: +window.game.plant.time.toFixed(2), clock: +window.game.clock.toFixed(2), waiting: window.game.stage.plant.stats.waiting, dynUnits: window.game.stage.plant.stats.dynamicUnits, units: window.game.stage.plant.stats.units })))); };
  await snap('growing', +secs * 1000);
  await p.evaluate(() => { window.game.playing = false; });
  await snap('paused 0-5s', 5000);
  await snap('paused 5-10s', 5000);
  await snap('paused 10-15s', 5000);
  await b.close();
})();
