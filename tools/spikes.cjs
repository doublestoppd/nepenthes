// Slow frames while the plant grows at top speed, GPU drawing excluded: node tools/spikes.cjs [url] [seed] [day] [seconds]
const { chromium } = require('playwright');
(async () => {
  const [url = 'http://localhost:5173', seed = '7', day = '40', secs = '60'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.addInitScript(() => {
    const S = (window.__s = { render: 0, list: [], n: 0, sum: 0, on: false, t0: 0, upd: 0, parts: {} });
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((ts) => {
      S.render = 0; S.upd = 0; S.parts = {};
      const a = performance.now();
      cb(ts);
      const d = performance.now() - a - S.render;
      if (S.on) { S.n++; S.sum += d; if (d > 12) S.list.push([+((a - S.t0) / 1000).toFixed(1), Math.round(d) + '(mesh ' + Math.round(S.upd) + ' ' + Object.entries(S.parts).map(([k, v]) => k + Math.round(v)).join(',') + ')']); }
    });
  });
  await page.goto(`${url}/?demo=1&seed=${seed}&day=${day}&hour=13&lens=0`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.evaluate(() => {
    const g = window.game, S = window.__s, r = g.stage.renderer, f = r.render.bind(r);
    r.render = (...a) => { const t0 = performance.now(); f(...a); S.render += performance.now() - t0; };
    const pv = g.stage.plant, u = pv.update.bind(pv);
    pv.update = (...a) => { const t0 = performance.now(); u(...a); S.upd += performance.now() - t0; S.parts.rebuilt = pv.stats.rebuilt; S.parts.nextId = g.plant.nextId; };
    for (const m of ['staticSolid', 'staticSheet', 'dynSolid', 'dynSheet']) { const o = pv[m], f = o.set.bind(o); o.set = (...a) => { const t0 = performance.now(); const r = f(...a); S.parts[m] = (S.parts[m] || 0) + performance.now() - t0; return r; }; }
    g.playing = true; g.speedIdx = 2; S.t0 = performance.now(); S.on = true;
  });
  await page.waitForTimeout(+secs * 1000);
  const r = await page.evaluate(() => { const S = window.__s; return { frames: S.n, mean: +(S.sum / S.n).toFixed(2), slow: S.list.length, day: +window.game.plant.time.toFixed(1), list: S.list.filter((x) => parseInt(x[1]) >= 25).map((x) => x.join('s:')).join(' ') }; });
  console.log(JSON.stringify(r));
  await browser.close();
})();
