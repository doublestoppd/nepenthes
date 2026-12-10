// Worker turnaround at top speed: ms from asking for organ meshes to getting them, and for growth steps.
const { chromium } = require('playwright');
(async () => {
  const [seed = '21', day = '80', secs = '25'] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 320, height: 240 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(`${process.env.BASE || 'http://localhost:5173'}/?demo=1&seed=${seed}&day=${day}&hour=13&lens=0`);
  await p.waitForFunction('window.__ready', null, { timeout: 60000 });
  await p.evaluate(() => {
    const g = window.game, sim = g.sim, S = (window.__t = { build: [], n: [], clockLag: [] });
    const bld = sim.build.bind(sim);
    sim.build = (t, reqs, cb) => { const t0 = performance.now(); bld(t, reqs, (r) => { S.build.push(performance.now() - t0); S.n.push(reqs.length); cb(r); }); };
    const pv = g.stage.plant, u = pv.update.bind(pv);
    pv.update = (st, t, now) => { S.clockLag.push(st.time - t); u(st, t, now); };
    g.playing = true; g.speedIdx = 2;
  });
  await p.waitForTimeout(+secs * 1000);
  console.log(JSON.stringify(await p.evaluate(() => { const S = window.__t; const q = (a, f) => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor((s.length - 1) * f)].toFixed(3); }; return { batches: S.build.length, organsPerBatch: q(S.n, 0.5), buildMsMed: q(S.build, 0.5), buildMs95: q(S.build, 0.95), buildMsMax: q(S.build, 1), leadDaysMin: q(S.clockLag, 0), leadDaysMed: q(S.clockLag, 0.5), workerBuildMsAvg: +window.game.sim.buildMs.toFixed(1), day: +window.game.plant.time.toFixed(1) }; })));
  await b.close();
})();
