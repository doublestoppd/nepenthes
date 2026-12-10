// A self-running measurement for a real device (?diag=1). It works on a throwaway plant, switches parts of the picture
// off one at a time to see what each costs, then grows at top speed and pauses, logging once a second. The result is
// plain text to copy and send. Nothing is uploaded anywhere.
import type { Game } from './game';

interface Loose {
  [k: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export function runDiag(game: Game): void {
  const g = game as unknown as Loose, stage = g.stage as Loose, pv = stage.plant as Loose, sim = g.sim as Loose;
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:99;background:rgba(10,14,12,.92);color:#dfe;font:12px/1.35 ui-monospace,Menlo,monospace;padding:10px;border-radius:10px;max-height:92vh;overflow:auto';
  const status = document.createElement('div');
  status.textContent = 'Diagnostic starting… please leave the page open and do not touch it (about 2 minutes).';
  box.appendChild(status);
  document.body.appendChild(box);

  const lines: string[] = [];
  const log = (s: string): void => void lines.push(s);
  const frames: number[] = [];
  let last = 0;
  const onFrame = (ms: number): void => {
    if (last) frames.push(ms - last);
    last = ms;
    requestAnimationFrame(onFrame);
  };
  requestAnimationFrame(onFrame);
  // time the page's own code takes each frame, split into the plant update and the drawing calls
  let cpuAll = 0, cpuPlant = 0, cpuDraw = 0, cpuN = 0;
  const fr = stage.frame.bind(stage), pu = pv.update.bind(pv), dr = stage.draw.bind(stage);
  pv.update = (...a: unknown[]): void => {
    const t = performance.now();
    pu(...a);
    cpuPlant += performance.now() - t;
  };
  stage.draw = (): void => {
    const t = performance.now();
    dr();
    cpuDraw += performance.now() - t;
  };
  stage.frame = (...a: unknown[]): void => {
    const t = performance.now();
    fr(...a);
    cpuAll += performance.now() - t;
    cpuN++;
  };
  const cpu = (): string => {
    const n = Math.max(1, cpuN), out = `js ms/frame ${(cpuAll / n).toFixed(1)} (plant ${(cpuPlant / n).toFixed(1)}, draw calls ${(cpuDraw / n).toFixed(1)})`;
    cpuAll = cpuPlant = cpuDraw = cpuN = 0;
    return out;
  };
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  /** frame statistics over the next `ms` */
  const sample = async (ms: number): Promise<string> => {
    frames.length = 0;
    cpu();
    await wait(ms);
    const f = [...frames].sort((a, b) => a - b);
    if (!f.length) return 'no frames';
    const q = (p: number): number => f[Math.min(f.length - 1, Math.floor(p * f.length))]!;
    const mean = f.reduce((a, b) => a + b, 0) / f.length;
    return `fps ${(1000 / mean).toFixed(1)}  frame ms median ${q(0.5).toFixed(1)} p95 ${q(0.95).toFixed(1)} max ${f[f.length - 1]!.toFixed(0)}  long ${f.filter((x) => x > 50).length}/${f.length}  ${cpu()}`;
  };

  void (async () => {
    try {
      await wait(2500);
      const gl = stage.renderer.getContext() as WebGLRenderingContext;
      const [rw, rh] = stage.renderSize();
      log('NEPENTHES DIAGNOSTIC');
      log(`ua: ${navigator.userAgent}`);
      log(`screen ${screen.width}x${screen.height} dpr ${window.devicePixelRatio} window ${innerWidth}x${innerHeight} render ${rw}x${rh}`);
      log(`gpu: ${stage.gpu}  maxTex ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}  cores ${navigator.hardwareConcurrency ?? '?'}  mem ${(navigator as Loose).deviceMemory ?? '?'}GB  worker ${sim.threaded}`);
      const info = stage.renderer.info;
      log(`draw calls ${info.render.calls}  triangles ${info.render.triangles}  plant tris ${pv.stats.triangles}  units ${pv.stats.units}`);
      log('');
      log('A. STILL PICTURE, parts switched off one at a time (3 s each)');
      const test = async (name: string, on: () => void, off: () => void): Promise<void> => {
        status.textContent = `Testing: ${name}…`;
        on();
        await wait(900);
        log(`${name.padEnd(26)} ${await sample(3000)}`);
        off();
      };
      const none = (): void => {};
      await test('everything on', none, none);
      await test('forest hidden', () => (stage.forest.group.visible = false), () => (stage.forest.group.visible = true));
      await test('plant hidden', () => (pv.group.visible = false), () => (pv.group.visible = true));
      await test('both hidden (sky only)', () => (stage.forest.group.visible = pv.group.visible = false), () => (stage.forest.group.visible = pv.group.visible = true));
      await test('reduced quality', () => (stage.look = { ...stage.look, reduced: true }), () => (stage.look = { ...stage.look, reduced: false }));
      await test('everything on (again)', none, none);
      await wait(1200);

      log('');
      const merged = [pv.staticSolid, pv.staticSheet, pv.dynSolid, pv.dynSheet] as Loose[];
      const grow = async (secs: number, label: string): Promise<void> => {
        g.speedIdx = 2;
        g.playing = true;
        for (let i = 1; i <= secs; i += 3) {
          status.textContent = `${label}… ${i}/${secs} s`;
          log(`  ${String(i).padStart(2)}-${String(i + 2).padStart(2)} s  ${await sample(3000)}  day ${g.plant.time.toFixed(1)}`);
        }
        g.playing = false;
        await wait(1500);
      };
      const still = async (name: string): Promise<void> => {
        status.textContent = `Measuring: ${name}…`;
        log(`${name.padEnd(34)} ${await sample(3000)}`);
      };

      log('');
      log('B. GROWING 15 s with NOTHING SENT to the graphics chip (same work in the page and the worker)');
      const saved = merged.map((m) => ({ set: m.set, append: m.append, erase: m.erase }));
      const fake = (parts: unknown[]): [number, number][] => parts.map(() => [0, 0]);
      merged.forEach((m) => {
        m.set = fake;
        m.append = fake;
        m.erase = (): void => {};
      });
      const tex = pv.look.texture as Loose;
      const texVersion = tex.version;
      const holdTex = setInterval(() => (tex.version = texVersion), 0);
      const look = pv.look as Loose, setRow = look.setRow;
      look.setRow = function (this: Loose, r: number, f: Float32Array): void {
        setRow.call(this, r, f);
        tex.version = texVersion;
      };
      await grow(15, 'Growing without uploads');
      await still('paused after growing, no uploads');
      clearInterval(holdTex);
      look.setRow = setRow;
      merged.forEach((m, k) => Object.assign(m, saved[k]));
      pv.reset();
      await wait(2500);
      await still('plant re-sent once, still paused');

      log('');
      log('C. GROWING 15 s normally');
      await grow(15, 'Growing normally');
      await still('paused after growing normally');

      log('');
      log('D. LEFT IDLE (paused)');
      for (const s of [10, 20, 30]) {
        status.textContent = `Idle… ${s}/30 s`;
        await wait(7000);
        log(`after ${s} s idle`.padEnd(34) + ` ${await sample(3000)}`);
      }
      status.textContent = 'Hiding the picture briefly…';
      const cv = stage.renderer.domElement as HTMLCanvasElement;
      cv.style.visibility = 'hidden';
      await still('canvas hidden');
      cv.style.visibility = '';
      const pr = stage.renderer.getPixelRatio();
      stage.renderer.setPixelRatio(1);
      stage.lastW = stage.lastH = 0;
      stage.resize();
      await wait(800);
      await still('pixel ratio 1 (a third the size)');
      stage.renderer.setPixelRatio(pr);
      stage.lastW = stage.lastH = 0;
      stage.resize();
      await wait(800);
      await still('back to full size');
      const mem = (performance as Loose).memory;
      if (mem) log(`js heap ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB`);
    } catch (e) {
      log(`ERROR: ${String((e as Error)?.stack ?? e)}`);
    }
    const text = lines.join('\n');
    status.textContent = 'Done. Tap Copy and paste the report into the chat.';
    const btn = document.createElement('button');
    btn.textContent = 'Copy report';
    btn.style.cssText = 'margin:8px 0;padding:10px 16px;font:600 15px system-ui;border-radius:8px;border:0;background:#9fd36a;color:#111';
    const area = document.createElement('textarea');
    area.value = text;
    area.readOnly = true;
    area.style.cssText = 'width:100%;height:55vh;background:#000;color:#cfc;font:11px ui-monospace,Menlo,monospace;border:1px solid #354';
    btn.onclick = (): void => {
      area.select();
      const ok = (): void => void (btn.textContent = 'Copied');
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(ok, () => document.execCommand('copy') && ok());
      else if (document.execCommand('copy')) ok();
    };
    box.append(btn, area);
  })();
}
