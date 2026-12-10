// Stills of plants grown with stem mechanics, with and without the shrub.
const { chromium } = require('playwright');
const out = process.argv[2];
(async () => {
  const b = await chromium.launch();
  for (const [name, q] of [['mech_shrub', '&day=110'], ['mech_shrub_side', '&day=110&zoom=1&cy=0.5&yaw=80&pitch=8'], ['mech_free60', '&support=0&day=60&zoom=1&cy=0.3&yaw=60&pitch=10'], ['mech_free85', '&support=0&day=85'], ['mech_free120', '&support=0&day=120'], ['mech_free120_side', '&support=0&day=120&zoom=0.8&cy=0.15&yaw=120&pitch=12']]) {
    const p = await b.newPage({ viewport: { width: 800, height: 800 }, deviceScaleFactor: 1 });
    const errs = [];
    p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    await p.goto(`http://localhost:5173/?demo=1&seed=7&hour=13${q}`);
    await p.waitForFunction('window.__ready', null, { timeout: 180000 });
    await p.waitForTimeout(9000);
    await p.screenshot({ path: `${out}/${name}.png` });
    console.log(name, errs.join(' | '));
    await p.close();
  }
  await b.close();
})();
