// Visual hunt for plant parts drawn above the trellis. node tools/hunt.cjs [seed] [startDay] [seconds] [out prefix]
const { chromium } = require('playwright');
const { PNG } = (() => { try { return require('pngjs'); } catch { return {}; } })();
(async () => {
  const [seed = '7', day = '30', secs = '60', out = 'shots/hunt'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 640 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13&zoom=1&cy=0.5&cx=0&lens=0&mut=${process.env.MUT || 1}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await page.evaluate(() => { const g = window.game, s = g.stage; s.room.group.visible = false; s.life.group.visible = false; s.scene.fog = null; g.playing = true; g.speedIdx = 2; document.querySelectorAll('.top,.bar,.card,.panel').forEach((e) => (e.style.display = 'none')); });
  let hits = 0;
  for (let k = 0; k < +secs * 2.5; k++) {
    await page.waitForTimeout(400);
    // count pixels in the top fifth of the canvas that are not the background (sampled inside the page from a 2D copy)
    const r = await page.evaluate(async () => {
      const c = document.querySelector('canvas');
      await new Promise((res) => requestAnimationFrame(res));
      const bmp = await createImageBitmap(c);
      const w = 210, h = 320, o = new OffscreenCanvas(w, h), x = o.getContext('2d');
      x.drawImage(bmp, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, Math.round(h * 0.2)).data;
      const bg = [d[0], d[1], d[2]];
      let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 40) n++;
      return { n, t: +window.game.plant.time.toFixed(2) };
    });
    if (r.n > 3) { hits++; console.log('HIT day', r.t, 'pixels', r.n); if (hits <= 3) await page.screenshot({ path: `${out}-${hits}.png` }); }
    if (k % 50 === 49) console.log('day', r.t);
  }
  console.log('hits', hits);
  await browser.close();
})();
