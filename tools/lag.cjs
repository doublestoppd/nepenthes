// How far behind growing organs fall at top speed: node tools/lag.cjs [seed] [day] [seconds]
const { chromium } = require('playwright');
(async () => {
  const [seed = '7', day = '40', secs = '30', extra = ''] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 320, height: 240 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13&lens=0${extra}`);
  await p.waitForFunction('window.__ready', null, { timeout: 60000 });
  await p.evaluate(() => {
    const g = window.game, pv = g.stage.plant, u = pv.update.bind(pv);
    const S = (window.__l = { n: 0, wait: 0, lagMax: 0, lagSum: 0, frames: [], dyn: 0, ms: 0 });
    let last = performance.now();
    pv.update = (...a) => { const t0 = performance.now(); u(...a); S.ms += performance.now() - t0; S.n++; S.wait += pv.stats.waiting; S.lagMax = Math.max(S.lagMax, pv.stats.lag); S.lagSum += pv.stats.lag; S.dyn += pv.stats.dynamicUnits; S.frames.push(t0 - last); last = t0; };
    g.playing = true; g.speedIdx = 2;
  });
  await p.waitForTimeout(+secs * 1000);
  console.log(JSON.stringify(await p.evaluate(() => { const S = window.__l; const f = S.frames.slice(5).sort((a, b) => a - b); return { frames: S.n, growingAvg: +(S.dyn / S.n).toFixed(1), waitingAvg: +(S.wait / S.n).toFixed(2), lagAvg: +(S.lagSum / S.n).toFixed(2), lagMax: S.lagMax, meshMsAvg: +(S.ms / S.n).toFixed(2), frameMed: +f[f.length >> 1].toFixed(1), frame95: +f[Math.floor(f.length * 0.95)].toFixed(1), frameMax: +f[f.length - 1].toFixed(1), day: +window.game.plant.time.toFixed(1), threaded: window.game.sim.threaded, units: window.game.stage.plant.stats.units }; })));
  await b.close();
})();
