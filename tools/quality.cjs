// Default quality versus maximum, on a phone-like screen with three device pixels per point.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 220, height: 400 }, deviceScaleFactor: 3 });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto('http://localhost:5173/?demo=1&seed=5&day=8&hour=13');
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  const S = async (label) => { await p.waitForTimeout(4000); console.log(label, JSON.stringify(await p.evaluate(() => { const s = window.game.stage; return { ratio: s.renderer.getPixelRatio(), render: s.renderSize(), canvas: [s.canvas.width, s.canvas.height], max: !!s.look.maxQuality }; }))); };
  await S('default');
  await p.getByText('Advanced').click();
  await p.getByText('Maximum quality (may heat a phone)').click();
  await S('max on ');
  await p.getByText('Maximum quality (may heat a phone)').click();
  await S('max off');
  // the cap: count frames drawn in 3 s with the scene emptied so the software renderer is fast
  const count = (max) => p.evaluate(async (max) => { const g = window.game, s = g.stage; s.forest.group.visible = s.plant.group.visible = false; g.setLook({ maxQuality: max, lens: false, reduced: true }); let n = 0; const f = s.frame.bind(s); s.frame = (...a) => { n++; return f(...a); }; await new Promise((r) => setTimeout(r, 1000)); n = 0; await new Promise((r) => setTimeout(r, 3000)); s.frame = f; return +(n / 3).toFixed(1); }, max);
  console.log('frames/s capped', await count(false), ' uncapped', await count(true));
  await b.close();
})();
