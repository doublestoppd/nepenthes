// Reports drawn plant vertices that are far outside the plant's space. node tools/flyaway2.cjs [seed] [startDay] [seconds]
const { chromium } = require('playwright');
(async () => {
  const [seed = '7', day = '30', secs = '60'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 500, height: 400 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13&mut=${process.env.MUT || 1}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await page.evaluate(() => { const g = window.game; g.playing = true; g.speedIdx = 2; window.__bad = []; window.__maxY = -9;
    const pv = g.stage.plant, orig = pv.update.bind(pv);
    pv.update = (...a) => { const r = orig(...a);
      for (const name of ['staticSolid', 'staticSheet', 'dynSolid', 'dynSheet']) {
        const mm = pv[name]; if (!mm.mesh.visible) continue;
        const geo = mm.mesh.geometry, P = geo.attributes.position, M = geo.attributes.aMeta, I = geo.index; if (!P || !I) continue;
        const cnt = Math.min(I.count, geo.drawRange.count);
        for (let k = 0; k < cnt; k++) { const i = I.getX(k), y = P.getY(i), x = P.getX(i), z = P.getZ(i);
          if (y > window.__maxY) window.__maxY = y;
          if (!(y < 1.3 && y > -1 && Math.abs(x) < 1.2 && Math.abs(z) < 1.5)) { if (window.__bad.length < 40) window.__bad.push([+g.plant.time.toFixed(2), name, Math.round(M.getX(i)), Math.round(M.getY(i)), +x.toFixed(2), +y.toFixed(2), +z.toFixed(2)]); } }
      }
      return r; };
  });
  for (let k = 0; k < +secs; k++) {
    await page.waitForTimeout(1000);
    const r = await page.evaluate(() => { const b = window.__bad; window.__bad = []; return { b, t: window.game.plant.time, m: window.__maxY }; });
    const seen = {}; for (const h of r.b) seen[h[1] + ':' + h[2] + ':' + h[3]] = h;
    for (const h of Object.values(seen)) console.log(JSON.stringify(h));
    if (k % 20 === 19) console.log('day', r.t.toFixed(1), 'maxY', r.m.toFixed(2));
  }
  await browser.close();
})();
