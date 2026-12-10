// Game glue: owns the plant state, time, care actions, saving and the stage.
import * as THREE from 'three';
import { DRAIN_DAYS, mood } from '../engine/care';
import { WORLD_VERSION } from '../engine/world';
import { advance, createPlant, findPitcher, livePitchers, plantStage } from '../engine/grow';
import { FEED_INTERVAL_DAYS, canFeed, pitcherFluid, pitcherStage } from '../engine/timeline';
import { THEMES } from '../geom/look';
import { hash2 } from '../core/rng';
import { type GrowthParams, type PlantState, DEFAULT_PARAMS } from '../engine/types';
import { type LookSettings, DEFAULT_LOOK, Stage } from '../render/stage';
import { Sim } from './sim';
import { Sound } from './sound';

const SAVE_KEY = 'nepenthes.save.v1';
/** game days per real second */
/** Plant days per real second. At 1x a day lasts 40 s, so a full watering lasts about five minutes. */
export const SPEEDS = [0.025, 0.1, 0.5];
export const SPEED_LABELS = ['1×', '4×', '20×'];
export interface SelectedInfo {
  id: number;
  name: string;
  kind: string;
  stage: string;
  ageDays: number;
  fedCount: number;
  /** how full of fluid it is, 0..1 */
  fluid: number;
  canFeed: boolean;
  feedHint: string;
}

export interface Snapshot {
  seed: number;
  stage: string;
  pitchers: number;
  day: number;
  mood: string;
  water: number;
  mist: number;
  food: number;
  health: number;
  carefree: boolean;
  playing: boolean;
  speedIdx: number;
  replaying: boolean;
  replayDay: number;
  sound: boolean;
  selected: SelectedInfo | null;
  toast: string;
  toastAt: number;
  welcome: boolean;
  params: GrowthParams;
  /** the plant's inherited chance that a pitcher mutates, 0..1 */
  mutationGene: number;
  /** true while the test repaint is on */
  themed: boolean;
  look: LookSettings;
  hour: number;
  fps: number;
  /** fraction of full resolution the picture is being rendered at */
  res: number;
  renderSize: [number, number];
  gpu: string;
  softwareGpu: boolean;
  calls: number;
  triangles: number;
  plantTriangles: number;
  organs: number;
  stems: number;
  wide: boolean;
}

interface SaveFile {
  v: 1;
  /** layout of the surroundings the plant grew in (absent in saves from the first layout) */
  world?: number;
  plant: PlantState;
  look: LookSettings;
  speedIdx: number;
  sound: boolean;
}

export class Game {
  readonly stage: Stage;
  readonly sound = new Sound();
  plant: PlantState;
  readonly sim: Sim;
  /** the moment of the plant's life being shown: a steady clock, never ahead of what the engine has grown */
  private clock = 0;
  playing = false;
  speedIdx = 1;
  selected: number | null = null;
  private replayT: number | null = null;
  private replayRate = 1;
  private welcome = false;
  private toast = '';
  private toastAt = 0;
  private listeners = new Set<() => void>();
  private snap: Snapshot;
  private last = 0;
  private sinceSnap = 0;
  private sinceSave = 0;
  private raf = 0;
  private follow = true;
  private demo = false;
  private notice: string | null = null;
  private noticeFrames = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    // ?demo=1&seed=7&day=90&hour=14 shows a pre-grown plant without touching the saved game (used for screenshots)
    const q = new URLSearchParams(location.search);
    // ?diag=1 runs the device measurement on a throwaway plant (see diag.ts)
    this.demo = q.has('demo') || q.has('diag');
    if (q.get('lens') === '0') this.stage.look.lens = false;
    if (q.get('reduced') === '1') this.stage.look.reduced = true;
    if (q.get('max') === '1') this.stage.look.maxQuality = true;
    if (q.get('lod')) this.stage.diagDetail = Number(q.get('lod'));
    if (q.get('drama') === '0') this.stage.look.drama = false;
    const saved = this.demo ? null : this.load();
    let regrown = false;
    if (this.demo) {
      this.plant = createPlant(Number(q.get('seed') ?? 7), { ...DEFAULT_PARAMS, ...(q.has('mut') ? { mutation: Number(q.get('mut')) } : {}), ...(q.get('support') === '0' ? { support: 0 } : {}) });
      const days = Number(q.get('day') ?? (q.has('diag') ? 110 : 90));
      for (let d = 0; d < days; d++) {
        Object.assign(this.plant.care, { water: 0.9, mist: 0.9, food: 0.8 });
        advance(this.plant, Math.min(1, days - d));
      }
      if (q.has('hour')) this.stage.look.hour = Number(q.get('hour'));
      if (q.has('neglect')) Object.assign(this.plant.care, { water: 0.15, mist: 0.3, food: 0.1 });
    } else if (saved) {
      this.plant = saved.plant;
      if (saved.world !== WORLD_VERSION) {
        // The plant grew in surroundings that no longer exist. Grow the same seed again, to the same age, where it stands now.
        const old = saved.plant;
        this.plant = createPlant(old.seed, old.params);
        for (let d = 0; d < old.time; d++) {
          Object.assign(this.plant.care, { water: 0.9, mist: 0.9, food: 0.8 });
          advance(this.plant, Math.min(1, old.time - d));
        }
        this.plant.care = { ...old.care };
        regrown = true;
      }
      this.stage.look = { ...DEFAULT_LOOK, ...saved.look };
      this.speedIdx = saved.speedIdx ?? 1;
    } else {
      this.plant = createPlant(Math.floor(Math.random() * 999999) + 1);
      this.welcome = true;
    }
    // ?worker=0 keeps everything on the main thread (for comparison)
    this.sim = new Sim(q.get('worker') !== '0');
    this.sim.setPlant(this.plant);
    this.stage.plant.remote = this.sim;
    this.clock = this.plant.time;
    this.stage.setPlantBounds(this.plant, this.plant.time);
    this.stage.rig.frameAll(true);
    if (this.demo && q.has('zoom')) {
      this.follow = false;
      this.stage.rig.setView(Number(q.get('cx') ?? 0), Number(q.get('cy') ?? 0.3), Number(q.get('zoom')), Number(q.get('yaw') ?? 0), q.has('pitch') ? Number(q.get('pitch')) : undefined);
    }
    this.stage.rig.onTap = (x, y) => this.tap(x, y);
    this.stage.rig.onUserMove = () => {
      this.follow = this.stage.rig.isWide();
    };
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('pagehide', this.onHide);
    this.snap = this.makeSnapshot();
    if (regrown) {
      this.save();
      this.notice = 'Now growing wild in the cloud forest: your plant was regrown from its seed';
    }
    this.raf = requestAnimationFrame(this.tick);
    if (q.has('diag')) void import('./diag').then((m) => m.runDiag(this));
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('pagehide', this.onHide);
    this.sound.dispose();
    this.sim.dispose();
  }
  private onResize = (): void => this.stage.resize();
  private onHide = (): void => this.save();

  // ------------------------------------------------------------ store API for React
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): Snapshot => this.snap;
  private emit(): void {
    this.snap = this.makeSnapshot();
    for (const l of this.listeners) l();
  }

  // ------------------------------------------------------------ loop
  private tick = (ms: number): void => {
    // a notice from start-up is said once the picture has been up for a moment
    if (this.notice && ++this.noticeFrames > 20) {
      this.say(this.notice);
      this.notice = null;
    }
    this.raf = requestAnimationFrame(this.tick);
    // Thirty pictures a second unless maximum quality is on: the graphics chip then rests between frames instead of
    // racing, which is what keeps a phone cool. (The margin lets every second frame of a 60 Hz screen through.)
    if (!this.stage.look.maxQuality && this.last && ms - this.last < 1000 / 30 - 4) return;
    const dt = Math.min(0.1, this.last ? (ms - this.last) / 1000 : 0.016);
    this.last = ms;
    // The clock runs on while growing, and on to the engine's time after a pause, so nothing grown stays unseen.
    const rate = SPEEDS[this.speedIdx]!;
    if (this.playing && this.replayT === null) {
      const [x, y, z] = this.stage.growLightDir();
      this.sim.advanceTo(this.clock + (dt + this.sim.lead) * rate, [x, y, z]);
    }
    if (this.playing || this.clock < this.plant.time) this.clock = Math.min(this.plant.time, this.clock + dt * rate);
    // (the engine is never meant to be far ahead; if it is, show where it has got to rather than creep after it)
    if (this.plant.time - this.clock > 1) this.clock = this.plant.time;
    let viewT = this.clock;
    if (this.replayT !== null) {
      this.replayT += dt * this.replayRate;
      if (this.replayT >= this.clock) {
        this.replayT = null;
        this.stage.plant.steps = 3000;
        this.sound.chime();
        this.emit();
      } else viewT = this.replayT;
    }
    this.stage.setPlantBounds(this.plant, viewT);
    if (this.follow) this.stage.rig.frameAll();
    const selRow = this.selected !== null ? (findPitcher(this.plant, this.selected)?.pitcher.row ?? -10) : -10;
    this.sound.daylight = this.stage.daylight;
    const cr = this.plant.care;
    this.stage.dry = cr.carefree ? 0 : Math.min(1, Math.max(0, (0.38 - cr.water) / 0.3));
    this.stage.frame(dt, this.plant, viewT, selRow);
    this.sinceSnap += dt;
    this.sinceSave += dt;
    if (this.sinceSnap > 0.25) {
      this.sinceSnap = 0;
      if (this.selected !== null && !this.stage.plant.spots.has(this.selected) && this.replayT === null) this.selected = null;
      this.emit();
    }
    if (this.sinceSave > 6) {
      this.sinceSave = 0;
      this.saveSoon();
    }
  };

  // ------------------------------------------------------------ snapshot
  private makeSnapshot(): Snapshot {
    const st = this.plant, t = this.replayT ?? this.clock;
    const info = this.stage.info();
    let sel: SelectedInfo | null = null;
    if (this.selected !== null) {
      const f = findPitcher(st, this.selected);
      if (f) {
        const p = f.pitcher;
        const stg = pitcherStage(p, t);
        const last = p.fed.length ? p.fed[p.fed.length - 1]! : -1e9;
        const wait = FEED_INTERVAL_DAYS - (t - last);
        sel = {
          id: p.id,
          name: p.name,
          kind: `${p.mutant ? 'Mutant ' + (p.upper ? 'upper' : 'lower') : p.upper ? 'Upper' : 'Lower'} pitcher · ${p.shape.family} · ${this.themeName(p.id, p.look.theme) ?? (p.look.pattern === 'none' ? 'plain' : p.look.pattern)} · ${p.shape.lid} lid`,
          stage: stg,
          ageDays: Math.max(0, Math.floor(t - p.startAt)),
          fedCount: p.fed.length,
          fluid: pitcherFluid(p, t, st.care.mist).level,
          canFeed: canFeed(p, t),
          feedHint: stg === 'mature' ? (wait > 0 ? `Still digesting — ready in ${wait.toFixed(1)} days` : 'Ready for an insect') : stg === 'fading' || stg === 'withered' ? 'Too old to feed' : 'Not open yet',
        };
      }
    }
    return {
      seed: st.seed,
      stage: plantStage(st, t),
      pitchers: livePitchers(st, t).filter((x) => t < x.pitcher.dieAt + 7).length,
      day: Math.floor(t),
      mood: mood(st.care),
      water: st.care.water,
      mist: st.care.mist,
      food: st.care.food,
      health: st.care.health,
      carefree: !!st.care.carefree,
      playing: this.playing,
      speedIdx: this.speedIdx,
      replaying: this.replayT !== null,
      replayDay: Math.floor(t),
      sound: this.sound.enabled,
      selected: sel,
      toast: this.toast,
      toastAt: this.toastAt,
      welcome: this.welcome,
      params: st.params,
      mutationGene: st.genome.mutation ?? 0,
      themed: this.stage.plant.themeShuffle !== 0,
      look: this.stage.look,
      hour: this.stage.hour,
      fps: this.stage.fps,
      res: this.stage.resScale,
      renderSize: this.stage.renderSize(),
      gpu: this.stage.gpu,
      softwareGpu: this.stage.softwareGpu,
      calls: info.calls,
      triangles: info.triangles,
      plantTriangles: this.stage.plant.stats.triangles,
      organs: this.stage.plant.stats.units,
      stems: st.axes.length,
      wide: this.stage.rig.isWide(),
    };
  }
  private say(text: string): void {
    this.toast = text;
    this.toastAt = performance.now();
    this.emit();
  }

  // ------------------------------------------------------------ actions
  private tap(x: number, y: number): void {
    if (this.replayT !== null) return;
    const id = this.stage.pick(x, y, this.clock);
    if (id !== this.selected) this.sound.click();
    this.selected = id;
    this.emit();
  }
  dismissWelcome(watch: boolean): void {
    this.welcome = false;
    if (watch) {
      this.playing = true;
      this.speedIdx = 2;
    }
    this.save();
    this.emit();
  }
  newPlant(seed?: number): void {
    const s = seed && seed > 0 ? Math.floor(seed) : Math.floor(Math.random() * 999999) + 1;
    const params = { ...this.plant.params };
    const carefree = this.plant.care.carefree;
    this.plant = createPlant(s, params);
    if (carefree) this.plant.care.carefree = true;
    this.sim.setPlant(this.plant);
    this.clock = 0;
    this.selected = null;
    this.replayT = null;
    this.follow = true;
    this.stage.setPlantBounds(this.plant, 0);
    this.stage.rig.frameAll();
    this.save();
    this.say(`New seed ${s} sown`);
  }
  togglePlay(): void {
    this.playing = !this.playing;
    this.sound.click();
    this.emit();
  }
  cycleSpeed(): void {
    this.speedIdx = (this.speedIdx + 1) % SPEEDS.length;
    this.sound.click();
    this.emit();
  }
  water(): void {
    if (this.plant.care.water > 0.92) return this.say('The soil is already wet');
    this.sim.op({ kind: 'water' });
    this.sound.water();
    this.say('Watered');
  }
  mist(): void {
    if (this.plant.care.mist > 0.92) return this.say('The air is already humid');
    this.sim.op({ kind: 'mist' });
    this.stage.wet = 1;
    this.sound.mist();
    this.say('Misted');
  }
  /** Feed the selected pitcher, or failing that the one that has waited longest. */
  feed(id?: number): void {
    const st = this.plant;
    let target = id ?? this.selected ?? undefined;
    // the toolbar button skips a selected pitcher that cannot take an insect and finds one that can
    if (id === undefined && target !== undefined) {
      const sel = findPitcher(st, target);
      if (!sel || !canFeed(sel.pitcher, st.time)) target = undefined;
    }
    if (target === undefined) {
      const ready = livePitchers(st).filter((x) => canFeed(x.pitcher, st.time) && this.stage.plant.spots.has(x.pitcher.id));
      ready.sort((a, b) => (a.pitcher.fed[a.pitcher.fed.length - 1] ?? -1) - (b.pitcher.fed[b.pitcher.fed.length - 1] ?? -1));
      target = ready[0]?.pitcher.id;
      if (target === undefined) return this.say(livePitchers(st).length ? 'No pitcher is ready for an insect yet' : 'There are no pitchers yet');
    }
    const f = findPitcher(st, target);
    const spot = this.stage.plant.spots.get(target);
    if (!f || !spot) return;
    if (!canFeed(f.pitcher, st.time)) {
      const stg = pitcherStage(f.pitcher, st.time);
      return this.say(stg === 'mature' ? `${f.pitcher.name} is still digesting` : stg === 'fading' || stg === 'withered' ? `${f.pitcher.name} is too old to feed` : `${f.pitcher.name} is not open yet`);
    }
    this.sound.feed();
    const tid = target;
    this.stage.life.dive(new THREE.Vector3(...spot.anchors.mouth), new THREE.Vector3(...spot.anchors.throat), () => {
      const now = findPitcher(this.plant, tid);
      if (!now || !canFeed(now.pitcher, this.plant.time)) return;
      this.sim.op({ kind: 'feed', id: tid });
      this.say(`${f.pitcher.name} caught an insect`);
    });
  }
  select(id: number | null): void {
    this.selected = id;
    this.emit();
  }
  lookCloser(): void {
    if (this.selected === null) return;
    const s = this.stage.plant.spots.get(this.selected);
    if (!s) return;
    const H = s.pitcher.shape.height;
    this.follow = false;
    this.stage.rig.focus(new THREE.Vector3((s.base[0] + s.anchors.mouth[0]) / 2, s.base[1] + H * 0.62, s.anchors.mouth[2]), H * 0.72);
    this.emit();
  }
  home(): void {
    this.follow = true;
    // the button also turns the view back to the front
    this.stage.rig.frameAll(false, true);
    this.emit();
  }
  replay(): void {
    if (this.replayT !== null) {
      this.replayT = null;
      this.stage.plant.steps = 3000;
      return this.emit();
    }
    if (this.clock < 2) return this.say('Nothing to replay yet — let it grow first');
    this.selected = null;
    this.replayT = 0;
    this.replayRate = this.clock / Math.min(40, Math.max(10, this.clock / 5));
    this.stage.plant.steps = 400;
    this.follow = true;
    this.emit();
  }
  photo(): void {
    const url = this.stage.photo();
    const a = document.createElement('a');
    a.href = url;
    a.download = `nepenthes-seed${this.plant.seed}-day${Math.floor(this.plant.time)}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    this.say('Photo saved');
  }
  toggleSound(): void {
    this.sound.setEnabled(!this.sound.enabled);
    this.sound.click();
    this.save();
    this.emit();
  }
  private themeName(id: number, own: number | undefined): string | null {
    const sh = this.stage.plant.themeShuffle;
    const th = sh ? 1 + (hash2(id, sh) % THEMES.length) : own ?? 0;
    return th > 0 ? `${THEMES[th - 1]} theme` : null;
  }
  /** Test: repaint every pitcher with a random theme (a fresh draw each time), or put the natural colours back. */
  shuffleThemes(on: boolean): void {
    this.stage.plant.themeShuffle = on ? 1 + Math.floor(Math.random() * 1e6) : 0;
    this.say(on ? 'Every pitcher recoloured' : 'Natural colours restored');
    this.emit();
  }
  setParam<K extends keyof GrowthParams>(k: K, v: number): void {
    this.sim.op({ kind: 'params', params: { ...this.plant.params, [k]: v } });
    this.emit();
  }
  /**
   * Give the plant a shrub to climb, or take it away. Where a plant grows depends on this from its first climbing
   * node, so the same seed is grown again to the same age, with or without the shrub.
   */
  setSupport(on: boolean): void {
    const old = this.plant;
    if ((old.params.support !== 0) === on) return;
    const plant = createPlant(old.seed, { ...old.params, support: on ? 1 : 0 });
    for (let d = 0; d < old.time; d++) {
      Object.assign(plant.care, { water: 0.9, mist: 0.9, food: 0.8 });
      advance(plant, Math.min(1, old.time - d));
    }
    plant.care = { ...old.care };
    this.plant = plant;
    this.sim.setPlant(plant);
    this.clock = plant.time;
    this.selected = null;
    this.replayT = null;
    this.follow = true;
    this.stage.setPlantBounds(plant, plant.time);
    this.stage.rig.frameAll(false, true);
    this.save();
    this.say(on ? 'Regrown with a shrub to climb' : 'Regrown with nothing to climb');
  }
  /** Switch the need for watering, misting and feeding on or off. */
  setCarefree(on: boolean): void {
    this.sim.op({ kind: 'carefree', on });
    this.say(on ? 'Care-free: the plant looks after itself' : 'Care matters again');
    this.save();
    this.emit();
  }
  setLook(patch: Partial<LookSettings>): void {
    this.stage.look = { ...this.stage.look, ...patch };
    this.emit();
  }
  resetAdvanced(): void {
    this.sim.op({ kind: 'params', params: { ...DEFAULT_PARAMS, support: this.plant.params.support } });
    this.stage.look = { ...DEFAULT_LOOK };
    this.emit();
  }

  // ------------------------------------------------------------ persistence
  private save(): void {
    if (this.welcome || this.demo) return;
    try {
      const file: SaveFile = { v: 1, world: WORLD_VERSION, plant: this.plant, look: this.stage.look, speedIdx: this.speedIdx, sound: this.sound.enabled };
      localStorage.setItem(SAVE_KEY, JSON.stringify(file));
    } catch {
      /* storage full or unavailable: the game still runs */
    }
  }
  /** The regular save while the game runs: the plant is turned into text off the main thread, so no frame waits. */
  private saveSoon(): void {
    if (this.welcome || this.demo) return;
    const rest = { v: 1, world: WORLD_VERSION, look: this.stage.look, speedIdx: this.speedIdx, sound: this.sound.enabled };
    this.sim.serialise((plant) => {
      try {
        localStorage.setItem(SAVE_KEY, `{"plant":${plant},${JSON.stringify(rest).slice(1)}`);
      } catch {
        /* storage full or unavailable: the game still runs */
      }
    });
  }
  private load(): SaveFile | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const f = JSON.parse(raw) as SaveFile;
      if (f.v !== 1 || f.plant?.version !== 1 || !Array.isArray(f.plant.axes)) return null;
      f.plant.params = { ...DEFAULT_PARAMS, ...f.plant.params };
      return f;
    } catch {
      return null;
    }
  }
}

export const CARE_DAYS = DRAIN_DAYS;
