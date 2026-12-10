// Messages sent to the worker and not yet answered, while growing at top speed with the worker made slow.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 160, height: 200 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto('http://localhost:5173/?demo=1&seed=21&day=100&hour=13&lens=0&reduced=1');
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.evaluate(() => {
    const g = window.game, w = g.sim.worker, C = (window.__q = { out: 0, max: 0, sent: 0, got: 0 });
    g.stage.forest.group.visible = false;
    // every answer arrives 150 ms late, as from a worker much slower than the screen
    const send = w.postMessage.bind(w); w.postMessage = (m) => { if (m.type === 'advance' || m.type === 'build') { C.out++; C.sent++; C.max = Math.max(C.max, C.out); } send(m); };
    const on = w.onmessage; w.onmessage = (e) => setTimeout(() => { if (e.data.type === 'built' || e.data.type === 'state' || e.data.days > 0) { C.out = Math.max(0, C.out - 1); C.got++; } on(e); }, 150);
    g.playing = true; g.speedIdx = 2;
  });
  await p.waitForTimeout(30000);
  console.log('growing', JSON.stringify(await p.evaluate(() => ({ ...window.__q, fps: +window.game.stage.fps.toFixed(1), day: +window.game.plant.time.toFixed(1), clock: +window.game.clock.toFixed(1) }))));
  await p.evaluate(() => { window.game.playing = false; window.__q.sent = window.__q.got = 0; });
  await p.waitForTimeout(4000);
  console.log('paused 4s', JSON.stringify(await p.evaluate(() => ({ ...window.__q, day: +window.game.plant.time.toFixed(1) }))));
  await b.close();
})();
