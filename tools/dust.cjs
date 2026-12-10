// Close look at the dust motes, brightened so their shape can be judged: node tools/dust.cjs out.png
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 700, height: 500 }, deviceScaleFactor: 2 });
  await p.goto('http://localhost:5173/?demo=1&seed=7&day=60&hour=22&zoom=0.45&cx=0&cy=0.6');
  await p.waitForFunction('window.__ready', null, { timeout: 60000 });
  await p.evaluate(() => { const l = window.game.stage.life; const u = l.update.bind(l); l.update = (...a) => { u(...a); l.dustMat.opacity = 1; l.dustMat.size = 0.03; }; });
  await p.waitForTimeout(3000);
  await p.screenshot({ path: process.argv[2] });
  await b.close();
})();
