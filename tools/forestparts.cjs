// Triangles of the forest, mesh by mesh.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 200, height: 300 } });
  await p.goto(`http://localhost:5173/?demo=1&seed=7&day=110&hour=13&lens=0&reduced=1${process.argv[2] || ''}`);
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.waitForTimeout(3000);
  console.log(JSON.stringify(await p.evaluate(() => { const s = window.game.stage; const out = []; const f = s.forest || s.scene; f.group ? 0 : 0; (f.group || f).traverse((m) => { if (!m.isMesh || !m.visible) return; const g = m.geometry; const n = (g.index ? g.index.count : g.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1); out.push([m.name || m.material.name || m.type, m.isInstancedMesh ? m.count : 1, Math.round(n), m.castShadow ? 'S' : '']); }); return { dist: s.rig.distance, out }; })));
  await b.close();
})();
