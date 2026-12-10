// CPU cost of keeping the plant meshes up to date while it grows at top speed: node tools/prof.cjs [seed] [day] [seconds]
const { chromium } = require('playwright');
(async () => {
  const [seed = '7', day = '70', secs = '45'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13&lens=0`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.evaluate(() => {
    const g = window.game, pv = g.stage.plant, P = (window.__p = { n: 0, upd: 0, max: 0, rebuilt: 0, dyn: 0, parts: {} });
    const wrap = (obj, name, label) => { const f = obj[name].bind(obj); obj[name] = (...a) => { const t0 = performance.now(); const r = f(...a); P.parts[label] = (P.parts[label] || 0) + performance.now() - t0; return r; }; };
    const u = pv.update.bind(pv);
    pv.update = (...a) => { const t0 = performance.now(); u(...a); const d = performance.now() - t0; P.n++; P.upd += d; P.max = Math.max(P.max, d); P.rebuilt += pv.stats.rebuilt; P.dyn += pv.stats.dynamicUnits; };
    for (const m of ['staticSolid', 'staticSheet', 'dynSolid', 'dynSheet']) wrap(pv[m], 'set', 'merge:' + m);
    wrap(pv.look, 'setRow', 'setRow');
    g.playing = true; g.speedIdx = 2;
  });
  await page.waitForTimeout(+secs * 1000);
  const r = await page.evaluate(() => { const P = window.__p, g = window.game; return { frames: P.n, msPerFrame: +(P.upd / P.n).toFixed(2), maxMs: +P.max.toFixed(1), rebuiltPerFrame: +(P.rebuilt / P.n).toFixed(1), dynUnits: +(P.dyn / P.n).toFixed(0), parts: Object.fromEntries(Object.entries(P.parts).map(([k, v]) => [k, +(v / P.n).toFixed(2)])), day: +g.plant.time.toFixed(1), tris: g.stage.plant.stats.triangles }; });
  console.log(JSON.stringify(r));
  await browser.close();
})();
