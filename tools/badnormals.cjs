// Count vertices whose normal is zero-length or not a number, at a given level of detail.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 200, height: 300 } });
  await p.goto(`http://localhost:5173/?demo=1&seed=7&day=110&hour=13&lens=0&reduced=1${process.argv[2] || ''}`);
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.waitForTimeout(6000);
  console.log(JSON.stringify(await p.evaluate(() => { const pv = window.game.stage.plant, out = { keys: null, verts: 0 }; for (const u of pv.units.values()) for (const m of [u.solid, u.sheet]) { if (!m) continue; out.keys = out.keys || Object.keys(m); const n = m.normal, nv = n.length / 3; for (let i = 0; i < nv; i++) { out.verts++; const l = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]); const part = Math.round(m.meta[i * 4 + 1]); if (!(l > 0.5)) { out['bad' + part] = (out['bad' + part] || 0) + 1; } } } return out; })));
  await b.close();
})();
