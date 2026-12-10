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
      await test('lens off', () => (stage.look = { ...stage.look, lens: false }), () => (stage.look = { ...stage.look, lens: true }));
      await test('mist off', () => (stage.diagNoMist = true), () => (stage.diagNoMist = false));
      await test('reduced quality', () => (stage.look = { ...stage.look, reduced: true }), () => (stage.look = { ...stage.look, reduced: false }));
      await test('everything on (again)', none, none);
      await wait(1200);

      log('');
      log('B. GROWING at top speed, one line a second');
      log('sec | fps | worst frame ms | day | clock | in flight | turnaround ms | build ms | waiting | growing organs | rebuilt/s | plant tris');
      let rebuilt = 0;
      const up = pv.update.bind(pv);
      pv.update = (...a: unknown[]): void => {
        up(...a);
        rebuilt += pv.stats.rebuilt;
      };
      const row = async (i: number): Promise<void> => {
        frames.length = 0;
        rebuilt = 0;
        await wait(1000);
        const worst = frames.length ? Math.max(...frames) : 0, mean = frames.length ? frames.reduce((a, b) => a + b, 0) / frames.length : 0;
        log(`${String(i).padStart(3)} | ${(mean ? 1000 / mean : 0).toFixed(0).padStart(3)} | ${worst.toFixed(0).padStart(4)} | ${g.plant.time.toFixed(2)} | ${g.clock.toFixed(2)} | ${Number(sim.inFlight).toFixed(3)} | ${(Number(sim.turnaround) * 1000).toFixed(0)} | ${Number(sim.buildMs).toFixed(1)} | ${pv.stats.waiting} | ${pv.stats.dynamicUnits} | ${rebuilt} | ${pv.stats.triangles}`);
      };
      g.speedIdx = 2;
      g.playing = true;
      for (let i = 1; i <= 15; i++) {
        status.textContent = `Growing… ${i}/15 s`;
        await row(i);
      }
      g.playing = false;
      log('');
      log('C. PAUSED, same columns');
      for (let i = 1; i <= 5; i++) {
        status.textContent = `Paused, still measuring… ${i}/5 s`;
        await row(i);
      }
      log('');
      log('D. PAUSED AFTER GROWING: what is slow, and what brings the speed back (3 s each)');
      const merged = [pv.staticSolid, pv.staticSheet, pv.dynSolid, pv.dynSheet] as Loose[];
      await test('paused, everything on', none, none);
      await test('finished parts hidden', () => { merged.slice(0, 2).forEach((m) => (m.mesh.userData.w = m.mesh.visible, (m.mesh.visible = false))); }, () => { merged.slice(0, 2).forEach((m) => (m.mesh.visible = m.mesh.userData.w)); });
      await test('growing parts hidden', () => { merged.slice(2).forEach((m) => (m.mesh.userData.w = m.mesh.visible, (m.mesh.visible = false))); }, () => { merged.slice(2).forEach((m) => (m.mesh.visible = m.mesh.userData.w)); });
      await test('plant hidden', () => (pv.group.visible = false), () => (pv.group.visible = true));
      await test('forest hidden', () => (stage.forest.group.visible = false), () => (stage.forest.group.visible = true));
      await test('reduced quality', () => (stage.look = { ...stage.look, reduced: true }), () => (stage.look = { ...stage.look, reduced: false }));
      log('-- resets, each kept, in order:');
      await test('1 repack finished parts', () => (pv.staticFull = true), none);
      await test('2 new buffers, finished', () => { merged.slice(0, 2).forEach((m) => (m.vcap = m.icap = 0)); pv.staticFull = true; }, none);
      await test('3 new buffers, all + rebuild', () => { merged.forEach((m) => (m.vcap = m.icap = 0)); pv.reset(); }, none);
      await test('4 new picture buffer', () => { stage.rt?.dispose(); stage.rt = null; }, none);
      await test('5 new shadow map', () => { stage.key.shadow.map?.dispose(); stage.key.shadow.map = null; }, none);
      await test('6 look table re-sent', () => { pv.lookT = -1e9; }, none);
      log(`final: ${await sample(3000)}`);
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
