// Checks the "Reduce quality" checkbox: render size and shadow map before and after ticking it.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(process.argv[2] || 'http://localhost:5173/?demo=1&seed=7&day=60&hour=13');
  await p.waitForFunction('window.__ready', null, { timeout: 60000 });
  const read = () => p.evaluate(() => { const g = window.game, s = g.getSnapshot(); return { res: s.res, size: s.renderSize, shadow: g.stage.key.shadow.mapSize.x, hasMap: !!g.stage.key.shadow.map }; });
  await p.waitForTimeout(1500);
  console.log('default', JSON.stringify(await read()));
  await p.getByText('Advanced').click();
  await p.getByText('Reduce quality (for a slow device)').click();
  await p.waitForTimeout(1500);
  console.log('ticked', JSON.stringify(await read()));
  await p.screenshot({ path: process.argv[3] });
  await p.getByText('Reduce quality (for a slow device)').click();
  await p.waitForTimeout(1500);
  console.log('unticked', JSON.stringify(await read()));
  await b.close();
})();
