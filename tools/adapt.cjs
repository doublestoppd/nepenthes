// Usage: node tools/adapt.cjs <url> <outPrefix> — lets adaptive resolution step down on the slow software renderer while
// zooming, then switches the lens off, then loses and restores the graphics context; reports any dark frame.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
(async () => {
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 700, height: 900 } });
page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('error: ' + m.text()); });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.evaluate(() => { window.game.stage.adaptive = true; });
const shots = [];
const snap = async (name) => { const f = `${out}-${name}.png`; await page.screenshot({ path: f }); shots.push(f); console.log(name, await page.evaluate(() => window.game.stage.resScale)); };
for (let i = 0; i < 14; i++) {
  await page.mouse.move(350, 450);
  await page.mouse.wheel(0, i % 2 ? 300 : -300);
  await page.waitForTimeout(1500);
  await snap('zoom' + i);
}
await page.evaluate(() => window.game.setLook({ lens: false }));
await page.waitForTimeout(2500);
await snap('nolens');
await page.evaluate(() => { const gl = window.game.stage.renderer.getContext(); window.__ext = gl.getExtension('WEBGL_lose_context'); window.__ext.loseContext(); });
await page.waitForTimeout(1500);
await page.evaluate(() => window.__ext.restoreContext());
await page.waitForTimeout(6000);
await snap('restored');
await browser.close();
console.log(execFileSync('python3', ['-c', `
import sys
from PIL import Image, ImageStat
for f in sys.argv[1:]:
    m = sum(ImageStat.Stat(Image.open(f).convert('RGB')).mean) / 3
    print(('DARK ' if m < 25 else 'ok   ') + f, round(m, 1))
`, ...shots]).toString());
})();
