// Stills of the plant from several angles: node tools/orbit.cjs <seed> <day> <hour> <outdir> [zoom]
const { chromium } = require('playwright');
(async () => {
  const [seed = '21', day = '120', hour = '13', out = '.', zoom = '0.6'] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  for (const [name, yaw, pitch, cy] of [['front', 0, 4, 0.3], ['right', 90, 8, 0.3], ['back', 180, 8, 0.3], ['left', 270, 8, 0.3], ['above', 35, 55, 0.2], ['low', -30, -12, 0.3]]) {
    await p.goto(`${process.env.BASE || 'http://localhost:5173'}/?demo=1&seed=${seed}&day=${day}&hour=${hour}&zoom=${zoom}&cx=0&cy=${cy}&yaw=${yaw}&pitch=${pitch}`);
    await p.waitForFunction('window.__ready', null, { timeout: 90000 });
    await p.waitForTimeout(2500);
    await p.screenshot({ path: `${out}/orbit_${hour}_${name}.png` });
  }
  await b.close();
})();
