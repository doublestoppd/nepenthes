// Stills of a plant grown with nothing to climb.
const { chromium } = require('playwright');
const out = process.argv[2];
(async () => {
  const b = await chromium.launch();
  for (const [name, q] of [['crawl_front', '&day=110'], ['crawl_above', '&day=110&zoom=0.9&cy=0.05&pitch=60&yaw=30'], ['crawl_side', '&day=110&zoom=0.6&cy=0.1&yaw=100&pitch=10'], ['crawl_young', '&day=45&pitch=25'], ['crawl_s3', '&seed=3&day=140&pitch=40&yaw=-40']]) {
    const p = await b.newPage({ viewport: { width: 900, height: 800 }, deviceScaleFactor: 1 });
    await p.goto(`http://localhost:5173/?demo=1&seed=7&hour=13&support=0${q}`);
    await p.waitForFunction('window.__ready', null, { timeout: 180000 });
    await p.waitForTimeout(8000);
    await p.screenshot({ path: `${out}/${name}.png` });
    console.log(name, JSON.stringify(await p.evaluate(() => { const st = window.game.plant; let maxY = 0, maxR = 0, n = 0; for (const a of st.axes) for (const k of a.nodes) { maxY = Math.max(maxY, k.pos[1]); maxR = Math.max(maxR, Math.hypot(k.pos[0], k.pos[2])); n++; } return { axes: st.axes.length, nodes: n, maxY, maxR }; })));
    await p.close();
  }
  await b.close();
})();
