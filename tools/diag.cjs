const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto('http://localhost:5173/?diag=1');
  await p.waitForSelector('textarea', { timeout: 240000 });
  console.log(await p.$eval('textarea', (t) => t.value));
  await p.screenshot({ path: process.argv[2] });
  await b.close();
})();
