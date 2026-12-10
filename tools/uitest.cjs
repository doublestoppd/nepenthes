// Drives the real UI in headless Chromium: node tools/uitest.cjs [baseUrl]
const { chromium, devices } = require('playwright');
const base = process.argv[2] || 'http://localhost:5173/';
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const log = (...a) => console.log(...a);
const status = (p) => p.locator('.status').innerText();
async function open(ctx, url) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => log('PAGEERROR', e.message));
  p.on('console', (m) => { if (m.type() === 'error') log('CONSOLE', m.text()); });
  await p.goto(url); await p.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  return p;
}
const pitcherPoint = (p) => p.evaluate(() => {
  const g = window.game, st = g.stage, t = g.plant.time, cam = st.rig.camera, r = st.canvas.getBoundingClientRect();
  let best = null;
  for (const s of st.plant.spots.values()) {
    if (!(t > s.pitcher.openAt + 4 && t < s.pitcher.dieAt - 6)) continue;
    const H = s.pitcher.shape.height;
    const v = new cam.position.constructor(s.base[0], s.base[1] + H * 0.5, s.base[2]).project(cam);
    const x = r.left + (v.x + 1) / 2 * r.width, y = r.top + (1 - v.y) / 2 * r.height;
    if (y < 80 || y > r.height - 140 || x < 20 || x > r.width - 20) continue;
    if (st.pick(x, y, t) !== s.pitcher.id) continue;
    if (!best || s.base[2] > best.z) best = { x, y, z: s.base[2], id: s.pitcher.id };
  }
  return best;
});
(async () => {
  const browser = await chromium.launch({ args });
  // A: first visit, grow, save, reload
  let ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  let p = await open(ctx, base);
  log('A welcome visible:', await p.locator('.welcome').isVisible());
  await p.screenshot({ path: 'shots/u1-welcome.png' });
  await p.getByText('Watch it grow').click();
  log('A after welcome:', await status(p));
  for (let i = 0; i < 4 && !(await p.locator('.bar').innerText()).includes('20×'); i++) await p.locator('.btn', { hasText: 'Speed' }).click();
  await p.waitForTimeout(25000);
  const s1 = await status(p); log('A after 25s at 20x:', s1);
  const lv = () => p.evaluate(() => { const c = window.game.plant.care; return [c.water, c.mist, c.food].map((v) => +v.toFixed(2)).join(','); });
  log('A care before:', await lv());
  await p.locator('.btn', { hasText: 'Water' }).click(); await p.locator('.btn', { hasText: 'Mist' }).click();
  log('A care after water+mist:', await lv(), '| toast:', await p.locator('.toast').innerText().catch(() => ''));
  await p.locator('.btn', { hasText: 'Pause' }).click();
  await p.getByText('Advanced', { exact: true }).click(); await p.waitForTimeout(600);
  await p.screenshot({ path: 'shots/u2-advanced.png' });
  log('A stats:', (await p.locator('.stats').innerText()).replace(/\n/g, ' '));
  const day = await p.evaluate(() => window.game.plant.time);
  const sig = await p.evaluate(() => JSON.stringify(window.game.plant).length);
  await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await p.reload(); await p.waitForFunction(() => window.__ready === true);
  const day2 = await p.evaluate(() => window.game.plant.time);
  log('A reload: day', day.toFixed(2), '->', day2.toFixed(2), '| same size:', sig === await p.evaluate(() => JSON.stringify(window.game.plant).length), '| welcome:', await p.locator('.welcome').isVisible(), '|', await status(p));
  await ctx.close();
  // B: selection, feed, look closer, replay, photo
  ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  p = await open(ctx, base + '?demo=1&seed=7&day=95&hour=13'); await p.waitForTimeout(1500);
  let pt = await pitcherPoint(p); log('B pitcher point:', JSON.stringify(pt));
  await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(500);
  log('B card:', (await p.locator('.card').innerText()).replace(/\n/g, ' | '));
  await p.screenshot({ path: 'shots/u3-card.png' });
  const feedBtn = p.locator('.card .small', { hasText: 'Feed' });
  if (await feedBtn.isEnabled()) { await feedBtn.click(); await p.waitForTimeout(400); log('B fed -> toast:', await p.locator('.toast').innerText().catch(() => ''), '| hint:', await p.locator('.card .hint').innerText(), '| feed enabled now:', await feedBtn.isEnabled()); }
  else log('B feed disabled:', await p.locator('.card .hint').innerText());
  await p.getByText('Look closer').click(); await p.waitForTimeout(2500);
  await p.screenshot({ path: 'shots/u4-closer.png' });
  log('B whole-plant chip visible:', await p.getByText('Whole plant').isVisible());
  // pan + wheel limits
  const drag = async (dx, dy) => { for (let k = 0; k < 4; k++) { await p.mouse.move(640, 400); await p.mouse.down(); await p.mouse.move(640 + dx, 400 + dy, { steps: 6 }); await p.mouse.up(); } await p.waitForTimeout(1200); };
  await drag(-600, -380); await p.screenshot({ path: 'shots/u5a.png' });
  await drag(600, 380); await p.screenshot({ path: 'shots/u5b.png' });
  await p.mouse.move(640, 400); for (let i = 0; i < 40; i++) await p.mouse.wheel(0, -400);
  await p.waitForTimeout(1500); await p.screenshot({ path: 'shots/u5c.png' });
  for (let i = 0; i < 80; i++) await p.mouse.wheel(0, 400);
  await p.waitForTimeout(1800); await p.screenshot({ path: 'shots/u5d.png' });
  await p.getByText('Whole plant').click().catch(() => log('B no whole plant chip after zoom out')); await p.waitForTimeout(1500);
  await p.locator('.btn', { hasText: 'Feed' }).click(); await p.waitForTimeout(300);
  log('B toolbar feed toast:', await p.locator('.toast').innerText().catch(() => ''));
  await p.locator('.btn', { hasText: 'Replay' }).click(); await p.waitForTimeout(5000);
  log('B replay status:', await status(p)); await p.screenshot({ path: 'shots/u6-replay.png' });
  await p.locator('.btn', { hasText: 'Stop' }).click(); await p.waitForTimeout(300); log('B after stop:', await status(p));
  const dl = p.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await p.locator('.btn', { hasText: 'Photo' }).click();
  const d = await dl; if (d) { await d.saveAs('shots/u-photo.png'); log('B photo:', d.suggestedFilename()); } else log('B photo: NO DOWNLOAD');
  await p.locator('.btn', { hasText: 'Sound' }).click(); await p.waitForTimeout(300); log('B sound:', await p.locator('.btn', { hasText: 'Sound' }).innerText());
  await p.locator('.btn', { hasText: 'New plant' }).click(); await p.getByText('Sow new seed').click(); await p.waitForTimeout(800); log('B new plant:', await status(p));
  await ctx.close();
  // C: phone, touch
  ctx = await browser.newContext({ ...devices['iPhone 13'] });
  p = await open(ctx, base + '?demo=1&seed=21&day=110&hour=15'); await p.waitForTimeout(1500);
  await p.screenshot({ path: 'shots/u7-phone.png' });
  pt = await pitcherPoint(p); log('C pitcher point:', JSON.stringify(pt));
  if (pt) { await p.touchscreen.tap(pt.x, pt.y); await p.waitForTimeout(500); log('C card:', await p.locator('.card').isVisible()); await p.getByText('Look closer').click(); await p.waitForTimeout(2500); await p.screenshot({ path: 'shots/u8-phone-card.png' }); }
  await p.getByText('Advanced', { exact: true }).tap(); await p.waitForTimeout(500); await p.screenshot({ path: 'shots/u9-phone-adv.png' });
  const ov = await p.evaluate(() => { const b = document.querySelector('.bar').getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), Math.round(b.bottom), innerWidth, innerHeight, document.documentElement.scrollWidth]; });
  log('C bar left,right,bottom,vw,vh,scrollW:', ov.join(','));
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
