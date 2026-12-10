// Click-test of the orbit camera: drag, wheel, tap a pitcher from the side, Look closer, Whole plant, pinch, old-save regrow.
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2] || '.';
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  const view = () => p.evaluate(() => { const g = window.game.stage.rig.goal; return { yaw: +(g.yaw * 57.3).toFixed(0), pitch: +(g.pitch * 57.3).toFixed(0), d: +g.d.toFixed(2), x: +g.x.toFixed(2), y: +g.y.toFixed(2), z: +g.z.toFixed(2) }; });
  await p.goto('http://localhost:5173/?demo=1&seed=21&day=120&hour=13');
  await p.waitForFunction('window.__ready', null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  console.log('start', JSON.stringify(await view()));
  await p.mouse.move(200, 400); await p.mouse.down(); await p.mouse.move(100, 430, { steps: 8 }); await p.mouse.up();
  console.log('drag', JSON.stringify(await view()));
  await p.mouse.wheel(0, -300);
  console.log('wheel', JSON.stringify(await view()));
  await p.mouse.move(200, 400); await p.mouse.down({ button: 'right' }); await p.mouse.move(230, 360, { steps: 6 }); await p.mouse.up({ button: 'right' });
  console.log('right-drag', JSON.stringify(await view()));
  await p.waitForTimeout(1200);
  // tap pitchers: project each spot to the screen and click the first that selects
  const pts = await p.evaluate(() => { const st = window.game.stage, c = st.rig.camera, o = []; for (const s of st.plant.spots.values()) { const b = s.base, v = c.position.clone().set(b.x ?? b[0], (b.y ?? b[1]) + s.pitcher.shape.height * 0.5, b.z ?? b[2]).project(c); o.push([(v.x + 1) * 195, (1 - v.y) * 422, v.z]); } return o; }).catch((e) => (console.log('spots?', e.message), []));
  let sel = null;
  for (const [x, y, z] of pts) { if (z > 1 || x < 20 || x > 370 || y < 110 || y > 690) continue; await p.mouse.click(x, y); sel = await p.evaluate(() => window.game.selected); if (sel !== null) break; }
  console.log('selected', sel);
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${out}/ui_selected.png` });
  const closer = p.getByText('Look closer');
  if (await closer.count()) { await closer.first().click(); await p.waitForTimeout(1500); console.log('closer', JSON.stringify(await view())); await p.screenshot({ path: `${out}/ui_closer.png` }); }
  const whole = p.getByText('Whole plant');
  if (await whole.count()) { await whole.first().click(); await p.waitForTimeout(1500); console.log('whole', JSON.stringify(await view())); }
  await p.screenshot({ path: `${out}/ui_whole.png` });
  // pinch with two touches through CDP
  const cdp = await ctx.newCDPSession(p);
  const tp = (pts) => pts.map(([x, y], id) => ({ x, y, id }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp([[150, 400], [250, 400]]) });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp([[150 - i * 10, 400], [250 + i * 10, 400]]) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  console.log('pinch-out', JSON.stringify(await view()));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp([[200, 400]]) });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp([[200 + i * 12, 400]]) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  console.log('one-finger', JSON.stringify(await view()));
  // an old save (no world tag) is regrown
  await p.goto('http://localhost:5173/?worker=0');
  await p.waitForFunction('window.__ready', null, { timeout: 90000 });
  const w = p.getByText('Watch it grow'); if (await w.count()) await w.first().click();
  await p.waitForTimeout(800);
  const info = await p.evaluate(() => { const g = window.game; for (let i = 0; i < 40; i++) g.sim.op ? 0 : 0; const k = Object.keys(localStorage)[0]; const f = JSON.parse(localStorage.getItem(k)); const had = f.world; delete f.world; f.plant.time = 30; localStorage.setItem(k, JSON.stringify(f)); return { k, had, seed: f.plant.seed }; });
  console.log('save', JSON.stringify(info));
  await p.evaluate(() => { window.game.save = () => {}; window.game.saveSoon = () => {}; });
  await p.goto('http://localhost:5173/?worker=0');
  await p.waitForFunction('window.__ready', null, { timeout: 90000 });
  await p.waitForTimeout(1800);
  console.log('reloaded', JSON.stringify(await p.evaluate((k) => { const g = window.game, f = JSON.parse(localStorage.getItem(k)); return { seed: g.plant.seed, time: +g.plant.time.toFixed(1), nodes: g.plant.axes[0].nodes.length, world: f.world, status: document.body.innerText.match(/regrown[^\n]*/)?.[0] }; }, info.k)));
  await b.close();
})();
