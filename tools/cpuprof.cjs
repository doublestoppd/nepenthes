// Where the CPU time goes while the plant grows at top speed (self time by function): node tools/cpuprof.cjs [seed] [day] [seconds]
const { chromium } = require('playwright');
(async () => {
  const [seed = '7', day = '70', secs = '25'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.goto(`http://localhost:5173/?demo=1&seed=${seed}&day=${day}&hour=13&lens=0`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.evaluate(() => { window.game.playing = true; window.game.speedIdx = 2; });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await cdp.send('Profiler.start');
  await page.waitForTimeout(+secs * 1000);
  const { profile } = await cdp.send('Profiler.stop');
  const self = new Map(); let total = 0;
  const dt = profile.timeDeltas, byId = new Map(profile.nodes.map((n) => [n.id, n]));
  profile.samples.forEach((id, i) => { const n = byId.get(id); const k = n.callFrame.functionName + ' ' + n.callFrame.url.split('/').pop().split('?')[0]; self.set(k, (self.get(k) || 0) + dt[i]); total += dt[i]; });
  const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 28);
  for (const [k, v] of rows) console.log((v / total * 100).toFixed(1).padStart(5) + '%  ' + k);
  await browser.close();
})();
