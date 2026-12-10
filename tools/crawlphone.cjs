const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 420, height: 800 }, deviceScaleFactor: 1 });
  await p.goto('http://localhost:5173/?demo=1&seed=7&hour=13&support=0&day=120');
  await p.waitForFunction('window.__ready', null, { timeout: 180000 });
  await p.waitForTimeout(8000);
  await p.screenshot({ path: process.argv[2] + '/crawl_phone.png' });
  await b.close();
})();
