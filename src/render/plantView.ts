// Draws a PlantState at a given time. Organs are cached as mesh data and merged
// into four draw calls: settled organs (static) and developing organs (dynamic),
// each split into single-sided solids and double-sided sheets.
import * as THREE from 'three';
import type { Vec3 } from '../core/vec';
import { axisTip, flowerPose, leafPose, pitcherEnd, pitcherPose, tendrilGrow } from '../engine/timeline';
import type { Axis, LeafOrgan, PitcherOrgan, PlantState } from '../engine/types';
import { type SwayRoom, swayRoom } from '../engine/grow';
import { type MeshData, MeshBuilder } from '../geom/mesh';
import type { PitcherAnchors } from '../geom/pitcher';
import { THEMES } from '../geom/look';
import { hash2 } from '../core/rng';
import { setDetail } from '../geom/detail';
import { type LeafUnitAnchors, buildAxis, buildFlower, buildLeafUnit, writeLooks } from '../plantmesh/assemble';
import { type PlantMaterials, createPlantMaterials, LookTable } from './plantMaterial';

interface Unit {
  /** frame this unit's mesh was last rebuilt */
  built: number;
  sig: string;
  solid: MeshData | null;
  sheet: MeshData | null;
  settled: boolean;
  inStatic: boolean;
  /** where its triangles are in the settled meshes, while it is in them */
  sr?: { solid: [number, number] | null; sheet: [number, number] | null };
  seen: number;
  an?: LeafUnitAnchors;
  /** frame a rebuild was asked for from the background builder, 0 when none is outstanding */
  asked: number;
}

/** A mesh rebuilt in the background, handed back to the view. */
export interface BuiltUnit {
  key: string;
  sig: string;
  found: boolean;
  solid: MeshData | null;
  sheet: MeshData | null;
  an?: LeafUnitAnchors;
}
/**
 * Builds the meshes of growing organs off the main thread. When one is set, the view only asks and uploads; with none,
 * it builds them itself within a time budget.
 */
export interface BackgroundBuilder {
  /** changes on every new plant */
  readonly gen: number;
  /** true while a request for meshes is unanswered: the view then holds back further requests */
  readonly busy: boolean;
  /** false when the builder has had to fall back to the main thread: the view then builds for itself, within its budget */
  readonly threaded: boolean;
  readonly rooms: Map<number, SwayRoom>;
  build(t: number, reqs: { key: string; sig: string }[], built: (r: BuiltUnit[]) => void): void;
}

export interface PitcherSpot {
  pitcher: PitcherOrgan;
  leaf: LeafOrgan;
  base: Vec3;
  anchors: PitcherAnchors;
}

const ATTRS: [keyof MeshData & string, string, number][] = [
  ['position', 'position', 3],
  ['normal', 'normal', 3],
  ['uv', 'uv', 2],
  ['local', 'aLocal', 3],
  ['meta', 'aMeta', 4],
  ['swayPos', 'aSwayPos', 3],
];

/** A mesh whose buffers are refilled in place from a list of parts. */
class MergedMesh {
  readonly mesh: THREE.Mesh;
  private vcap = 0;
  private icap = 0;
  tris = 0;
  /** vertices and indices in use, and how many of those indices have been blanked out by erase() */
  private nv = 0;
  private ni = 0;
  wasted = 0;
  get used(): number {
    return this.ni;
  }
  constructor(material: THREE.Material, depth: THREE.Material, private dynamic: boolean) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.customDepthMaterial = depth;
    this.mesh.visible = false;
  }
  /** Replace everything. Returns where each part's triangles now are: [first index, count]. */
  set(parts: MeshData[]): [number, number][] {
    const ranges: [number, number][] = [];
    this.nv = this.ni = this.wasted = 0;
    let nv = 0, ni = 0;
    for (const p of parts) {
      nv += p.vertexCount;
      ni += p.indexCount;
    }
    this.tris = ni / 3;
    if (nv === 0) {
      this.mesh.visible = false;
      return ranges;
    }
    let g = this.mesh.geometry;
    if (nv > this.vcap || ni > this.icap) {
      g.dispose();
      g = new THREE.BufferGeometry();
      this.vcap = Math.ceil(nv * 1.3) + 256;
      this.icap = Math.ceil(ni * 1.3) + 512;
      for (const [, name, size] of ATTRS) {
        const a = new THREE.BufferAttribute(new Float32Array(this.vcap * size), size);
        if (this.dynamic) a.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute(name, a);
      }
      const idx = new THREE.BufferAttribute(new Uint32Array(this.icap), 1);
      if (this.dynamic) idx.setUsage(THREE.DynamicDrawUsage);
      g.setIndex(idx);
      this.mesh.geometry = g;
    }
    let v = 0, i = 0;
    const index = g.index!.array as Uint32Array;
    for (const p of parts) {
      for (const [key, name, size] of ATTRS) (g.getAttribute(name).array as Float32Array).set(p[key] as Float32Array, v * size);
      const src = p.index;
      for (let k = 0; k < p.indexCount; k++) index[i + k] = src[k]! + v;
      ranges.push([i, p.indexCount]);
      v += p.vertexCount;
      i += p.indexCount;
    }
    for (const [, name, size] of ATTRS) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, nv * size);
      a.needsUpdate = true;
    }
    g.index!.clearUpdateRanges();
    g.index!.addUpdateRange(0, ni);
    g.index!.needsUpdate = true;
    g.setDrawRange(0, ni);
    this.mesh.visible = true;
    this.nv = nv;
    this.ni = ni;
    return ranges;
  }
  /**
   * Add parts after what is already there, sending only the new data to the graphics card. Null if they do not fit
   * (the caller then replaces everything, which also makes more room).
   */
  append(parts: MeshData[]): [number, number][] | null {
    let nv = 0, ni = 0;
    for (const p of parts) {
      nv += p.vertexCount;
      ni += p.indexCount;
    }
    if (this.nv === 0 || this.nv + nv > this.vcap || this.ni + ni > this.icap) return null;
    const g = this.mesh.geometry, index = g.index!.array as Uint32Array, ranges: [number, number][] = [];
    let v = this.nv, i = this.ni;
    for (const p of parts) {
      for (const [key, name, size] of ATTRS) (g.getAttribute(name).array as Float32Array).set(p[key] as Float32Array, v * size);
      const src = p.index;
      for (let k = 0; k < p.indexCount; k++) index[i + k] = src[k]! + v;
      ranges.push([i, p.indexCount]);
      v += p.vertexCount;
      i += p.indexCount;
    }
    for (const [, name, size] of ATTRS) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      a.addUpdateRange(this.nv * size, nv * size);
      a.needsUpdate = true;
    }
    g.index!.addUpdateRange(this.ni, ni);
    g.index!.needsUpdate = true;
    this.nv += nv;
    this.ni += ni;
    this.tris = this.ni / 3;
    g.setDrawRange(0, this.ni);
    return ranges;
  }
  /** Stop drawing one part: its triangles are collapsed in place. The space comes back at the next set(). */
  erase(r: [number, number]): void {
    const idx = this.mesh.geometry.index!;
    (idx.array as Uint32Array).fill(0, r[0], r[0] + r[1]);
    idx.addUpdateRange(r[0], r[1]);
    idx.needsUpdate = true;
    this.wasted += r[1];
  }
}

const q = (x: number, steps: number): number => Math.round(x * steps);

export class PlantView {
  readonly group = new THREE.Group();
  readonly look = new LookTable();
  readonly mats: PlantMaterials;
  readonly spots = new Map<number, PitcherSpot>();
  private units = new Map<string, Unit>();
  private staticSolid: MergedMesh;
  private staticSheet: MergedMesh;
  private dynSolid: MergedMesh;
  private dynSheet: MergedMesh;
  private solidB = new MeshBuilder(1 << 13, 1 << 15);
  private sheetB = new MeshBuilder(1 << 11, 1 << 13);
  private frame = 0;
  private lastStaticAt = -1e9;
  private lookT = -1e9;
  private lastT = -1e9;
  private shuffle = 0;
  /** test switch: when not 0, every pitcher is repainted with a theme picked from this number */
  get themeShuffle(): number { return this.shuffle; }
  set themeShuffle(v: number) { this.shuffle = v; this.lookT = -1e9; }
  private plantRef: PlantState | null = null;
  /** set by the game when a background builder is available */
  remote: BackgroundBuilder | null = null;
  private inbox: BuiltUnit[] = [];
  private inboxGen = -1;
  /** free space round each leaf and pitcher, re-measured whenever the plant gains an organ */
  private rooms = new Map<number, SwayRoom>();
  private roomsKey = -1;
  /** quantisation of growth values; coarser while replaying fast */
  steps = 3000;
  /** CPU time a frame may spend rebuilding growing organs before they start taking turns */
  budgetMs = 5;
  /** waiting = growing organs left for a later frame; lag = frames the longest-waiting one is behind */
  stats = { triangles: 0, units: 0, dynamicUnits: 0, rebuilt: 0, waiting: 0, lag: 0 };

  constructor() {
    this.mats = createPlantMaterials(this.look);
    this.staticSolid = new MergedMesh(this.mats.solid, this.mats.depth, false);
    this.staticSheet = new MergedMesh(this.mats.sheet, this.mats.depth, false);
    this.dynSolid = new MergedMesh(this.mats.solid, this.mats.depth, true);
    this.dynSheet = new MergedMesh(this.mats.sheet, this.mats.depth, true);
    this.group.add(this.staticSolid.mesh, this.staticSheet.mesh, this.dynSolid.mesh, this.dynSheet.mesh);
  }

  /** Forget everything (new plant or reload). */
  reset(): void {
    this.roomsKey = -1;
    this.units.clear();
    this.spots.clear();
    // the merged meshes of the previous plant are always replaced, even when the new plant has nothing settled yet
    this.staticFull = true;
    this.lastStaticAt = -1e9;
    this.lookT = -1e9;
    this.humid = -1;
  }

  /** 0: full detail; 1: about half the triangles, for a distant view. Set by the stage from the camera's distance. */
  detail = 0;

  private leafSig(leaf: LeafOrgan, t: number): { sig: string; settled: boolean } {
    const s = this.steps;
    const lp = leafPose(leaf, t);
    const tg = leaf.tendril ? tendrilGrow(leaf, t) : 1;
    const p = leaf.tendril?.pitcher;
    let ps = '', pSettled = true;
    if (p) {
      const pp = pitcherPose(p, t);
      const shown = t >= p.startAt - 0.5;
      const pe = pitcherEnd(p, leaf, t);
      ps = shown ? `${q(pp.grow, s)},${q(pp.lidOpen, s >> 1)},${q(pp.wither, s >> 1)},${q(pe.droop, s >> 1)},${q(pe.fall, 300)}` : 'x';
      pSettled = shown && pp.grow >= 1 && pp.lidOpen >= 1 && (pp.wither <= 0 || pp.wither >= 1) && (pe.droop <= 0 || pe.fall >= 1);
    }
    const settled = lp.grow >= 1 && tg >= 1 && pSettled && (lp.wither <= 0 || lp.wither >= 1);
    const rm = this.rooms.get(leaf.id);
    // where it is: a leaf rides with its stem as the stem bends, and is drawn again when it has moved a millimetre or so
    const at = `${q(leaf.anchor[0], 800)},${q(leaf.anchor[1], 800)},${q(leaf.anchor[2], 800)},${q(leaf.dir[0], 60)},${q(leaf.dir[1], 60)},${q(leaf.dir[2], 60)}` + (p ? `,${q(p.frame.o[0], 800)},${q(p.frame.o[1], 800)},${q(p.frame.o[2], 800)}` : '');
    return { sig: `${at}|${q(lp.grow, s)},${q(tg, s)},${q(lp.wither, s >> 1)}|${ps}|${rm ? q(rm.leaf, 250) + ',' + q(rm.pitcher, 250) : ''}`, settled };
  }

  private axisSig(axis: Axis, t: number): { sig: string; settled: boolean } {
    const tip = axisTip(axis, t);
    const last = axis.nodes[axis.nodes.length - 1]!;
    const settled = axis.ended && t > last.bornAt + 9;
    // the taper near the tip relaxes over a few days, so include coarse time until settled
    let at = 0;
    for (const n of axis.nodes) at = (at * 31 + q(n.pos[0], 800) * 3 + q(n.pos[1], 800) * 5 + q(n.pos[2], 800) * 7) % 1000003;
    return { sig: settled ? 'done' + at : `${at},${q(tip, this.steps)},${q(t, this.steps >> 6)}`, settled };
  }

  /** Bring the meshes up to date with the plant at time t. Cheap when nothing changed. */
  update(st: PlantState, t: number, now: number): void {
    if (st !== this.plantRef) {
      this.plantRef = st;
      this.reset();
    }
    this.frame++;
    const remote = this.remote?.threaded ? this.remote : null;
    if (remote) this.rooms = remote.rooms;
    else if (st.nextId !== this.roomsKey) {
      this.roomsKey = st.nextId;
      this.rooms = swayRoom(st);
    }
    // A jump in time (a replay starting, a loaded game) is brought up to date here and now, in one go. Otherwise, with
    // a background builder, organs that are changing shape are rebuilt there: every one of them for the same moment,
    // so they move together, and however many there are the frame does not wait for them.
    const jump = Math.abs(t - this.lastT) > 0.75;
    this.lastT = t;
    const bg = remote && !jump ? remote : null;
    const asks: { key: string; sig: string }[] = [];
    let rebuilt = 0, dynDirty = false, membershipChanged = false;
    const t0 = performance.now();
    this.spots.clear();
    const queue: { u: Unit; sig: string; build: () => void }[] = [];
    const rebuild = (u: Unit, sig: string, build: () => void): void => {
      u.built = this.frame;
      this.solidB.nv = this.solidB.ni = 0;
      this.sheetB.nv = this.sheetB.ni = 0;
      build();
      u.solid = this.solidB.nv ? this.solidB.finish() : null;
      u.sheet = this.sheetB.nv ? this.sheetB.finish() : null;
      u.sig = sig;
      rebuilt++;
      this.dropStatic(u);
      dynDirty = true;
    };
    // meshes that came back from the background builder since the last frame
    if (this.inbox.length) {
      if (remote && this.inboxGen === remote.gen) {
        for (const r of this.inbox) {
          const u = this.units.get(r.key);
          if (!u) continue;
          u.asked = 0;
          if (!r.found) continue;
          u.built = this.frame;
          u.solid = r.solid;
          u.sheet = r.sheet;
          u.sig = r.sig;
          if (r.an) u.an = r.an;
          rebuilt++;
          this.dropStatic(u);
          dynDirty = true;
        }
      }
      this.inbox = [];
    }
    const spotLeaves: [LeafOrgan, Unit][] = [];
    setDetail(this.detail);
    const D = this.detail > 0 ? 'b' : 'a';
    const busy = bg ? bg.busy : false;
    const touch = (key: string, sig0: string, settled: boolean, build: () => void): void => {
      // the level of detail is part of what a mesh is: when it changes, every organ is built again, a few a frame
      const sig = D + sig0;
      let u = this.units.get(key);
      if (!u) {
        u = { built: -9, sig: '', solid: null, sheet: null, settled: false, inStatic: false, seen: 0, asked: 0 };
        this.units.set(key, u);
        membershipChanged = true;
      }
      u.seen = this.frame;
      if (u.sig !== sig) {
        // (an answer that has not come after a second and a half is taken as lost, and the organ is built here)
        const lost = u.asked > 0 && this.frame - u.asked > 90;
        if (bg && !lost) {
          // (one request at a time: while the builder is busy the organ waits and is asked for with the next batch)
          if (!u.asked && !busy) {
            u.asked = this.frame;
            asks.push({ key, sig });
          }
        } else if (u.sig === '' || (settled && u.sig[0] === D) || lost) {
          // Without a background builder: a new organ, or one that has just finished changing, is built at once. One
          // that is still growing joins the queue below, so a dozen organs growing together take turns.
          u.asked = 0;
          rebuild(u, sig, build);
        } else queue.push({ u, sig, build });
      }
      // an organ counts as settled once the mesh it shows is its final one
      const done = settled && u.sig === sig;
      if (u.settled !== done) {
        u.settled = done;
        membershipChanged = true;
      }
    };

    for (const axis of st.axes) {
      if (t < axis.bornAt) continue;
      const a = this.axisSig(axis, t);
      touch('A' + axis.id, a.sig, a.settled, () => buildAxis(this.solidB, axis, t));
      for (const n of axis.nodes) {
        const leaf = n.leaf;
        if (!leaf || t < leaf.bornAt || t >= leaf.shedAt) continue;
        const l = this.leafSig(leaf, t);
        const key = 'L' + leaf.id;
        touch(key, l.sig, l.settled, () => {
          this.units.get(key)!.an = buildLeafUnit(this.solidB, this.sheetB, leaf, t, this.rooms.get(leaf.id));
        });
        if (leaf.tendril?.pitcher) spotLeaves.push([leaf, this.units.get(key)!]);
      }
      for (const f of axis.flowers) {
        const pose = flowerPose(f, t);
        if (!pose.visible) continue;
        const s = this.steps >> 1;
        touch('F' + f.id, `${q(pose.grow, s)},${q(pose.bloom, s)},${q(pose.fade, s)}`, false, () => buildFlower(this.solidB, this.sheetB, axis, f, t));
      }
    }
    // Growing organs are rebuilt within a few milliseconds a frame, the one that has waited longest first. Each is a
    // frame or a few behind at worst when many grow at once at top speed; the sway never waits, it is in the shader.
    // (a jump in time, as when a replay starts, is brought up to date in one go)
    if (bg && asks.length) {
      const gen = bg.gen;
      bg.build(t, asks, (r) => {
        if (this.inboxGen !== gen) this.inbox = [];
        this.inboxGen = gen;
        for (const x of r) this.inbox.push(x);
      });
    }
    queue.sort((x, y) => x.u.built - y.u.built);
    let done = 0;
    for (; done < queue.length; done++) {
      if (done > 0 && !jump && performance.now() - t0 > this.budgetMs) break;
      rebuild(queue[done]!.u, queue[done]!.sig, queue[done]!.build);
    }
    this.stats.waiting = queue.length - done + asks.length;
    this.stats.lag = done < queue.length ? this.frame - queue[done]!.u.built : 0;
    for (const [leaf, u] of spotLeaves) {
      const p = leaf.tendril!.pitcher!, an = u.an;
      if (an?.pitcher && an.pitcherBase) this.spots.set(p.id, { pitcher: p, leaf, base: an.pitcherBase, anchors: an.pitcher });
    }
    // drop units that are no longer visible (shed, or time moved backwards)
    for (const [key, u] of this.units) {
      if (u.seen !== this.frame) {
        this.dropStatic(u);
        this.units.delete(key);
        dynDirty = true;
        membershipChanged = true;
      }
    }

    // Settled organs live in two meshes that are almost never sent to the graphics card again. An organ that settles
    // is added at the end (only its own data is sent); one that leaves (it starts to wither, or is shed) has its
    // triangles collapsed in place. Everything is repacked only when too much has been collapsed or there is no room.
    if (membershipChanged || this.staticFull) {
      const fresh: Unit[] = [];
      for (const u of this.units.values()) {
        if (u.inStatic && !u.settled) {
          this.dropStatic(u);
          dynDirty = true;
        } else if (u.settled && !u.inStatic) fresh.push(u);
      }
      const waste = this.staticSolid.wasted + this.staticSheet.wasted, used = this.staticSolid.used + this.staticSheet.used;
      if (this.staticFull || (waste > 20000 && waste > 0.35 * used)) fresh.length = 0, this.remergeStatic(), (dynDirty = true);
      else if (fresh.length && now - this.lastStaticAt > 0.2) {
        const so = fresh.filter((u) => u.solid), sh = fresh.filter((u) => u.sheet);
        const a = so.length ? this.staticSolid.append(so.map((u) => u.solid!)) : [], b = sh.length ? this.staticSheet.append(sh.map((u) => u.sheet!)) : [];
        if (!a || !b) this.remergeStatic();
        else {
          for (const u of fresh) {
            u.inStatic = true;
            u.sr = { solid: null, sheet: null };
          }
          so.forEach((u, k) => (u.sr!.solid = a[k]!));
          sh.forEach((u, k) => (u.sr!.sheet = b[k]!));
        }
        this.lastStaticAt = now;
        dynDirty = true;
      }
    }

    if (dynDirty) {
      const solids: MeshData[] = [], sheets: MeshData[] = [];
      let n = 0;
      for (const u of this.units.values()) {
        if (u.inStatic) continue;
        n++;
        if (u.solid) solids.push(u.solid);
        if (u.sheet) sheets.push(u.sheet);
      }
      this.dynSolid.set(solids);
      this.dynSheet.set(sheets);
      this.stats.dynamicUnits = n;
    }
    // the air's moisture as the pitchers feel it: it follows the mist level over a few seconds, so the fluid in them
    // rises and falls gently, also while time stands still
    const dtReal = Math.min(0.1, Math.max(0, now - this.lastNow));
    this.lastNow = now;
    this.humid = this.humid < 0 ? st.care.mist : this.humid + (st.care.mist - this.humid) * Math.min(1, dtReal * 0.5);
    if (rebuilt > 0 || Math.abs(t - this.lookT) > 0.04 || Math.abs(this.humid - this.lookHumid) > 0.004) {
      const sh = this.themeShuffle;
      writeLooks(st, t, (r, f) => this.look.setRow(r, f), sh ? (id) => 1 + (hash2(id, sh) % THEMES.length) : undefined, this.humid);
      this.lookHumid = this.humid;
      this.lookT = t;
    }
    this.mats.uniforms.uPlantTime.value = t;
    this.stats.triangles = this.staticSolid.tris + this.staticSheet.tris + this.dynSolid.tris + this.dynSheet.tris;
    this.stats.units = this.units.size;
    this.stats.rebuilt = rebuilt;
  }
  /** set when the settled meshes must be rebuilt from nothing (a new plant) */
  private staticFull = true;
  /** Take a unit out of the settled meshes, if it is in them. */
  private dropStatic(u: Unit): void {
    if (!u.inStatic) return;
    if (u.sr?.solid) this.staticSolid.erase(u.sr.solid);
    if (u.sr?.sheet) this.staticSheet.erase(u.sr.sheet);
    u.inStatic = false;
    u.sr = undefined;
  }
  /** Rebuild the settled meshes from every settled unit. */
  private remergeStatic(): void {
    const so: Unit[] = [], sh: Unit[] = [];
    for (const u of this.units.values()) {
      u.inStatic = u.settled;
      u.sr = u.settled ? { solid: null, sheet: null } : undefined;
      if (!u.settled) continue;
      if (u.solid) so.push(u);
      if (u.sheet) sh.push(u);
    }
    const a = this.staticSolid.set(so.map((u) => u.solid!)), b = this.staticSheet.set(sh.map((u) => u.sheet!));
    so.forEach((u, k) => (u.sr!.solid = a[k]!));
    sh.forEach((u, k) => (u.sr!.sheet = b[k]!));
    this.staticFull = false;
  }
  private humid = -1;
  private lookHumid = -1;
  private lastNow = 0;

  dispose(): void {
    for (const m of [this.staticSolid, this.staticSheet, this.dynSolid, this.dynSheet]) m.mesh.geometry.dispose();
    this.mats.solid.dispose();
    this.mats.sheet.dispose();
    this.mats.depth.dispose();
    this.look.texture.dispose();
  }
}
