// Themes and mutants: node tools/themes.cjs <out.png> [seed] [day] [shuffle] [mutation multiplier]
const { chromium } = require('playwright');
(async () => {
  const [out, seed = '7', day = '95', shuffle = '1', mult = ''] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || /shader|GLSL|ERROR/.test(m.text())) errs.push(m.text().slice(0, 600)); });
  const z = process.env.Z || 'zoom=0.2&cy=0.5&cx=0';
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13&${z}${mult ? '&mut=' + mult : ''}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await page.evaluate(([sh, th]) => { const g = window.game; if (+th) for (const ax of g.plant.axes) for (const nd of ax.nodes) { const p = nd.leaf && nd.leaf.tendril && nd.leaf.tendril.pitcher; if (p) p.look.theme = +th; } g.stage.plant.themeShuffle = +sh; }, [shuffle, process.env.THEME || '0']);
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => { const g = window.game; let n = 0, m = 0, th = 0; for (const ax of g.plant.axes) for (const nd of ax.nodes) { const p = nd.leaf && nd.leaf.tendril && nd.leaf.tendril.pitcher; if (p) { n++; if (p.mutant) m++; if (p.look.theme) th++; } } return { pitchers: n, mutants: m, themed: th, gene: g.plant.genome.mutation }; });
  console.log(JSON.stringify(info), errs.slice(0, 3).join('\n'));
  await page.screenshot({ path: out });
  await browser.close();
})();
