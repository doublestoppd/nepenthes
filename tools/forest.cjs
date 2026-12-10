// Stills of the forest: node tools/forest.cjs <outdir> <name>=<query> ...
const { chromium } = require('playwright');
(async () => {
  const [out, ...shots] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  p.on('console', (m) => { if (m.type() === 'error' || /THREE|shader|WebGL/i.test(m.text())) console.log('LOG', m.text().slice(0, 600)); });
  for (const s of shots) {
    const i = s.indexOf('='), name = s.slice(0, i), q = s.slice(i + 1);
    await p.goto(`http://localhost:5173/?demo=1&${q}`);
    await p.waitForFunction('window.__ready', null, { timeout: 120000 });
    await p.waitForTimeout(3500);
    await p.screenshot({ path: `${out}/${name}.png` });
  }
  console.log(JSON.stringify(await p.evaluate(() => { const i = window.game.stage.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, fps: +window.game.stage.fps.toFixed(1) }; })));
  await b.close();
})();
