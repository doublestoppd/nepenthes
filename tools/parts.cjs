// Triangles of the plant by kind of part.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 200, height: 300 } });
  await p.goto(`http://localhost:5173/?demo=1&seed=7&day=110&hour=13&lens=0&reduced=1${process.argv[2] || ''}`);
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.waitForTimeout(6000);
  console.log(JSON.stringify(await p.evaluate(() => { const pv = window.game.stage.plant, out = {}; let total = 0; for (const u of pv.units.values()) for (const m of [u.solid, u.sheet]) { if (!m) continue; for (let i = 0; i < m.indexCount; i += 3) { const part = Math.round(m.meta[m.index[i] * 4 + 1]); out[part] = (out[part] || 0) + 1; total++; } } out.total = total; out.shown = pv.stats.triangles; return out; })));
  await b.close();
})();
