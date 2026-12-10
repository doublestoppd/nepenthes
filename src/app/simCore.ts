// The part of the game that runs off the main thread: it owns the growing plant, advances it, and builds the meshes of
// organs that are changing shape. Plain data in, plain data out, no browser API, so it runs the same in a worker, on
// the main thread (the fallback) and in the unit tests.
import { advance, feedPitcher, swayRoom, type SwayRoom } from '../engine/grow';
import { mist as mistCare, water as waterCare } from '../engine/care';
import type { Axis, CareState, FlowerOrgan, GrowthParams, LeafOrgan, PlantState } from '../engine/types';
import type { Vec3 } from '../core/vec';
import { type MeshData, MeshBuilder } from '../geom/mesh';
import { setDetail } from '../geom/detail';
import { type LeafUnitAnchors, buildAxis, buildFlower, buildLeafUnit } from '../plantmesh/assemble';

/** One organ to rebuild. key = 'A' + axis id, 'L' + leaf id or 'F' + flower id; sig is handed back untouched. */
export interface BuildReq {
  key: string;
  sig: string;
}
export interface BuildResult {
  key: string;
  sig: string;
  /** false if the organ no longer exists */
  found: boolean;
  solid: MeshData | null;
  sheet: MeshData | null;
  an?: LeafUnitAnchors;
}

export type Op =
  | { kind: 'water' }
  | { kind: 'mist' }
  | { kind: 'feed'; id: number }
  | { kind: 'carefree'; on: boolean }
  | { kind: 'params'; params: GrowthParams };

export type ToSim =
  | { type: 'init'; gen: number; plant: PlantState }
  | { type: 'advance'; gen: number; days: number; lightDir: Vec3 }
  | { type: 'op'; gen: number; seq: number; op: Op }
  | { type: 'build'; gen: number; t: number; detail: number; reqs: BuildReq[] }
  | { type: 'save'; gen: number };

/** What changed in the plant since the last report. Whole stems are sent only when something in them changed. */
export interface StateMsg {
  type: 'state';
  gen: number;
  /** days this report accounts for, of those asked for with 'advance' */
  days: number;
  /** number of the last care action already included */
  seq: number;
  time: number;
  care: CareState;
  nextId: number;
  nextRow: number;
  nextBranchCheck: number;
  nextFlowerAt: number;
  fedCount: number;
  axes: [number, Axis][];
  /** leaf id, room round the blade, room round the pitcher; present only when it was measured again */
  rooms?: [number, number, number][];
}
export type FromSim = StateMsg | { type: 'built'; gen: number; results: BuildResult[]; /** time the building took */ ms: number } | { type: 'saved'; gen: number; json: string };

/** A number that changes whenever anything in a stem that the picture or the save file depends on changes. */
function axisMark(a: Axis): number {
  let m = a.nodes.length * 7919 + a.flowers.length * 104729 + (a.ended ? 1 : 0);
  for (const n of a.nodes) {
    // (stems move as they take up load: half a millimetre counts as a change)
    m += Math.round(n.pos[0] * 2000) * 3 + Math.round(n.pos[1] * 2000) * 5 + Math.round(n.pos[2] * 2000) * 7 + (n.leaf?.tendril ? 13 : 0);
    const l = n.leaf;
    if (!l) {
      m += 0.5;
      continue;
    }
    m += l.dieAt + l.shedAt * 3;
    const p = l.tendril?.pitcher;
    if (p) m += p.dieAt * 5 + p.fed.length * 11;
  }
  return m;
}

export function applyOp(st: PlantState, op: Op): void {
  if (op.kind === 'water') waterCare(st.care);
  else if (op.kind === 'mist') mistCare(st.care);
  else if (op.kind === 'feed') feedPitcher(st, op.id);
  else if (op.kind === 'carefree') st.care.carefree = op.on;
  else st.params = { ...op.params };
}

export class SimCore {
  private st: PlantState | null = null;
  private gen = 0;
  private seq = 0;
  private marks: number[] = [];
  private roomsKey = -1;
  private rooms = new Map<number, SwayRoom>();
  private solidB = new MeshBuilder(1 << 13, 1 << 15);
  private sheetB = new MeshBuilder(1 << 11, 1 << 13);

  /** Handle one message; returns the reply (if any) and the buffers that may be handed over without copying. */
  handle(m: ToSim): { reply: FromSim; transfer: ArrayBuffer[] } | null {
    if (m.type === 'init') {
      this.st = m.plant;
      this.gen = m.gen;
      this.seq = 0;
      // the sender already has this exact plant, so nothing in it counts as changed
      this.marks = m.plant.axes.map(axisMark);
      this.roomsKey = -1;
      return { reply: this.report(0), transfer: [] };
    }
    const st = this.st;
    if (!st || m.gen !== this.gen) return null;
    if (m.type === 'advance') {
      advance(st, m.days, { lightDir: m.lightDir });
      return { reply: this.report(m.days), transfer: [] };
    }
    if (m.type === 'op') {
      applyOp(st, m.op);
      this.seq = m.seq;
      return { reply: this.report(0), transfer: [] };
    }
    if (m.type === 'save') return { reply: { type: 'saved', gen: this.gen, json: JSON.stringify(st) }, transfer: [] };
    setDetail(m.detail);
    return this.build(st, m.t, m.reqs);
  }

  private report(days: number): StateMsg {
    const st = this.st!;
    const axes: [number, Axis][] = [];
    for (let i = 0; i < st.axes.length; i++) {
      const mark = axisMark(st.axes[i]!);
      if (this.marks[i] !== mark) {
        this.marks[i] = mark;
        axes.push([i, st.axes[i]!]);
      }
    }
    const msg: StateMsg = {
      type: 'state', gen: this.gen, days, seq: this.seq, time: st.time, care: st.care, nextId: st.nextId, nextRow: st.nextRow,
      nextBranchCheck: st.nextBranchCheck, nextFlowerAt: st.nextFlowerAt, fedCount: st.fedCount, axes,
    };
    if (st.nextId !== this.roomsKey) {
      this.roomsKey = st.nextId;
      this.rooms = swayRoom(st);
      msg.rooms = [...this.rooms].map(([id, r]) => [id, r.leaf, r.pitcher]);
    }
    return msg;
  }

  private build(st: PlantState, t: number, reqs: BuildReq[]): { reply: FromSim; transfer: ArrayBuffer[] } {
    const t0 = performance.now();
    const leaves = new Map<number, LeafOrgan>();
    const flowers = new Map<number, [Axis, FlowerOrgan]>();
    const axes = new Map<number, Axis>();
    for (const a of st.axes) {
      axes.set(a.id, a);
      for (const n of a.nodes) if (n.leaf) leaves.set(n.leaf.id, n.leaf);
      for (const f of a.flowers) flowers.set(f.id, [a, f]);
    }
    const results: BuildResult[] = [];
    const transfer: ArrayBuffer[] = [];
    for (const r of reqs) {
      const id = Number(r.key.slice(1)), kind = r.key[0];
      this.solidB.nv = this.solidB.ni = 0;
      this.sheetB.nv = this.sheetB.ni = 0;
      let found = true, an: LeafUnitAnchors | undefined;
      if (kind === 'A' && axes.has(id)) buildAxis(this.solidB, axes.get(id)!, t);
      else if (kind === 'L' && leaves.has(id)) an = buildLeafUnit(this.solidB, this.sheetB, leaves.get(id)!, t, this.rooms.get(id));
      else if (kind === 'F' && flowers.has(id)) buildFlower(this.solidB, this.sheetB, flowers.get(id)![0], flowers.get(id)![1], t);
      else found = false;
      const solid = found && this.solidB.nv ? this.solidB.finish() : null;
      const sheet = found && this.sheetB.nv ? this.sheetB.finish() : null;
      for (const d of [solid, sheet]) {
        if (!d) continue;
        for (const a of [d.position, d.normal, d.uv, d.local, d.meta, d.swayPos, d.index]) transfer.push(a.buffer as ArrayBuffer);
      }
      results.push({ key: r.key, sig: r.sig, found, solid, sheet, an });
    }
    return { reply: { type: 'built', gen: this.gen, results, ms: performance.now() - t0 }, transfer };
  }
}
