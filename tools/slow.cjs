// What adaptive quality settles on when the machine is very slow (software renderer): node tools/slow.cjs <out.png>
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto('http://localhost:5173/');
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  for (let i = 0; i < 6; i++) {
    await p.waitForTimeout(6000);
    console.log(JSON.stringify(await p.evaluate(() => { const s = window.game.stage; return { fps: +s.fps.toFixed(1), res: s.resScale, lensOff: s.autoLensOff, samples: s.samples, size: s.renderSize(), gpu: s.gpu, soft: s.softwareGpu }; })));
  }
  await p.screenshot({ path: process.argv[2] });
  await b.close();
})();
