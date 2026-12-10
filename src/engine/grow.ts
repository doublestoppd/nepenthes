// The growth engine. Plain data in, plain data out: no browser, no renderer.
//
// New growth is placed by scoring candidates against light, gravity, the
// trellis, and collisions with the plant's own parts and the fixed solids.
// Everything decided here is final: positions and shapes are stored once and
// never revised, so geometry is persistent across further growth and reloads.
import { Rng, subRng } from '../core/rng';
import { type Frame, type Vec3, add, addScaled, bezier, clamp, clamp01, cross, dist, dot, framePoint, frameDir, mix, norm, perp, projectOff, rotateAxis, scale, smoothstep, sub } from '../core/vec';
import { type LeafPlacement, type LeafShape, leafHalfWidth, leafMidrib } from '../geom/leaf';
import type { LeafLook, RGB } from '../geom/look';
import { type PitcherShape, PitcherForm } from '../geom/pitcher';
import { drainCare, newCare, vigour } from './care';
import { closestOnSeg, Colliders, pointSegDist } from './collide';
import { makeGenome, pitcherName } from './genome';
import { makePitcherLook, makePitcherShape, rollMutation } from './pitcherGen';
import { FLOWER_BLOOM_DAYS, FLOWER_FADE_DAYS, FLOWER_GROW_DAYS, LEAF_SENESCE_DAYS, PITCHER_SENESCE_DAYS, canFeed } from './timeline';
import { type Axis, type AxisKind, type Env, type GrowthParams, type LeafOrgan, type PitcherOrgan, type PlantState, type StemNode, type TendrilOrgan, DEFAULT_PARAMS } from './types';
import { type Capsule, CapKind, WORLD, archY, restingSurface, solidPenetration, supportStems, terrainY } from './world';

const FULL = { grow: 1, wither: 0 };
const BARS: Capsule[] = supportStems();
const NO_BARS: Capsule[] = [];
/** The stems there are to climb: none if the plant grows without a support. */
const barsOf = (st: PlantState): Capsule[] => (st.params.support === 0 ? NO_BARS : BARS);
const leafTag = (id: number): number => 100 + id;
export const MAX_ROWS = 1000;

export const DEFAULT_ENV: Env = { lightDir: norm([0.12, 0.9, 0.42]) };

// ---------------------------------------------------------------- creation

export function createPlant(seed: number, params: GrowthParams = DEFAULT_PARAMS): PlantState {
  const genome = makeGenome(seed);
  const rng = subRng(seed, 1, 1);
  const st: PlantState = {
    version: 1,
    seed,
    genome,
    params: { ...params },
    time: 0,
    axes: [],
    care: newCare(),
    nextId: 1,
    nextRow: 0,
    nextBranchCheck: 30,
    nextFlowerAt: rng.range(70, 95),
    fedCount: 0,
  };
  const heading = norm([rng.range(-0.06, 0.06), 1, rng.range(-0.04, 0.08)]);
  startAxis(st, 'main', [0, 0.003, 0], heading, genome.rosetteNodes, 0.2, new Colliders(), DEFAULT_ENV);
  return st;
}

function takeRow(st: PlantState): number {
  const r = st.nextRow;
  st.nextRow = (st.nextRow + 1) % MAX_ROWS;
  return r;
}

function startAxis(st: PlantState, kind: AxisKind, pos: Vec3, heading: Vec3, rosetteNodes: number, startSize: number, col: Colliders, env: Env): Axis {
  const id = st.axes.length;
  const rng = subRng(st.seed, id, 5);
  const axis: Axis = {
    id,
    row: takeRow(st),
    kind,
    bornAt: st.time,
    nodes: [],
    heading,
    ref: perp(heading),
    phase0: rng.range(0, Math.PI * 2),
    rosetteNodes,
    ended: false,
    flowers: [],
    startSize,
  };
  st.axes.push(axis);
  const node: StemNode = { pos, radius: stemRadius(axis, 0), bornAt: st.time, leaf: null };
  node.leaf = makeLeaf(st, axis, 0, node, heading, col, env);
  axis.nodes.push(node);
  addLeafColliders(col, node.leaf);
  return axis;
}

function sizeFactor(axis: Axis, k: number): number {
  return mix(axis.startSize, 1, smoothstep(0, Math.max(3, axis.rosetteNodes * 0.9), k));
}
function climbFactor(axis: Axis, k: number): number {
  return smoothstep(axis.rosetteNodes - 1, axis.rosetteNodes + 4, k);
}
function stemRadius(axis: Axis, k: number): number {
  return mix(0.0015, 0.0044, sizeFactor(axis, k)) * mix(1, 0.9, climbFactor(axis, k));
}

// ---------------------------------------------------------------- colliders

/** Rebuild the collision set from the saved state (stems, live leaves, pitchers, trellis). */
export function buildColliders(st: PlantState): Colliders {
  const col = new Colliders();
  for (const b of barsOf(st)) col.add(b.a, b.b, b.r, b.tag, CapKind.bar);
  for (const axis of st.axes) {
    for (let k = 1; k < axis.nodes.length; k++) col.add(axis.nodes[k - 1]!.pos, axis.nodes[k]!.pos, axis.nodes[k]!.radius, axis.id);
    for (const n of axis.nodes) if (n.leaf && n.leaf.shedAt > st.time) addLeafColliders(col, n.leaf);
  }
  return col;
}

function leafPlacement(l: LeafOrgan): LeafPlacement {
  return { anchor: l.anchor, dir: l.dir, side: l.side, stemDir: l.stemDir };
}

/** Stations across the blade, as fractions of its half width: together their capsules cover the whole sheet. */
const BLADE_LANES = [0, -0.42, 0.42, -0.82, 0.82];
const BLADE_SEGS = 8;

/** A blade as rows of thin capsules side by side: [a, b, radius, segment index]. */
function bladeCapsules(shape: LeafShape, place: LeafPlacement): [Vec3, Vec3, number, number][] {
  const m = leafMidrib(shape, place, FULL, BLADE_SEGS);
  const out: [Vec3, Vec3, number, number][] = [];
  for (let j = 0; j < BLADE_SEGS; j++) {
    const h0 = leafHalfWidth(shape, j / BLADE_SEGS, FULL), h1 = leafHalfWidth(shape, (j + 1) / BLADE_SEGS, FULL);
    const r = Math.max(0.0025, (h0 + h1) * 0.5 * 0.21);
    for (const x of BLADE_LANES) {
      if (x !== 0 && Math.max(h0, h1) < 0.006) continue;
      out.push([addScaled(m.p[j]!, m.s[j]!, h0 * x), addScaled(m.p[j + 1]!, m.s[j + 1]!, h1 * x), r, j]);
    }
  }
  return out;
}

function addLeafColliders(col: Colliders, leaf: LeafOrgan): void {
  const tag = leafTag(leaf.id);
  for (const [a, b, r] of bladeCapsules(leaf.shape, leafPlacement(leaf))) col.add(a, b, r, tag, CapKind.leaf);
  const td = leaf.tendril;
  if (!td) return;
  for (let i = 0; i + 1 < td.pts.length; i++) col.add(td.pts[i]!, td.pts[i + 1]!, td.r1, tag, CapKind.tendril);
  if (td.pitcher) addPitcherColliders(col, td.pitcher, tag);
}

/** Spheres along the body axis, world space. */
export function pitcherSpheres(shape: PitcherShape, frame: Frame): { c: Vec3; r: number }[] {
  const F = new PitcherForm(shape, { grow: 1, lidOpen: 1, wither: 0 });
  const out: { c: Vec3; r: number }[] = [];
  for (const v of [0.05, 0.14, 0.32, 0.5, 0.68, 0.86, 1.02]) out.push({ c: framePoint(frame, F.axis(v)), r: F.radius(Math.min(1, v)) + (v > 0.9 ? shape.periWidth * shape.height * 0.6 : 0) });
  return out;
}
function addPitcherColliders(col: Colliders, p: PitcherOrgan, tag: number): void {
  const s = pitcherSpheres(p.shape, p.frame);
  for (let i = 0; i + 1 < s.length; i++) col.add(s[i]!.c, s[i + 1]!.c, Math.max(s[i]!.r, s[i + 1]!.r), tag, CapKind.pitcher);
}

export interface SwayRoom {
  /** free space round the outer part of the blade, metres */
  leaf: number;
  /** free space round the pitcher, metres */
  pitcher: number;
}
export const SWAY_ROOM_MAX = 0.03;

function solidRoom(p: Vec3, r: number): number {
  for (let x = 0; x < SWAY_ROOM_MAX; x += 0.003) if (solidPenetration(p, r + x + 0.003) > 0) return x;
  return SWAY_ROOM_MAX;
}

/**
 * How far each leaf and pitcher can move before it touches something solid: the trellis, a stem, a pitcher, the pot.
 * The renderer limits each organ's sway to this, so parts that grew close together do not swing through each other.
 * Keyed by leaf id. A view of the plant as it stands; nothing is stored.
 */
export function swayRoom(st: PlantState): Map<number, SwayRoom> {
  const col = buildColliders(st);
  const out = new Map<number, SwayRoom>();
  for (const leaf of allLeaves(st)) {
    if (leaf.shedAt <= st.time) continue;
    const tag = leafTag(leaf.id);
    let lr = SWAY_ROOM_MAX;
    for (const [a, b, r, j] of bladeCapsules(leaf.shape, leafPlacement(leaf))) {
      if (j < 3) continue;
      lr = Math.min(lr, col.clearance(a, b, r, (t, kd) => t === tag || kd === CapKind.leaf || kd === CapKind.tendril, lr));
      if (j === BLADE_SEGS - 1) lr = Math.min(lr, solidRoom(b, r));
    }
    let pr = SWAY_ROOM_MAX;
    const p = leaf.tendril?.pitcher;
    if (p) {
      const sph = pitcherSpheres(p.shape, p.frame);
      for (let i = 0; i + 1 < sph.length; i++) {
        const rr = Math.max(sph[i]!.r, sph[i + 1]!.r);
        pr = Math.min(pr, col.clearance(sph[i]!.c, sph[i + 1]!.c, rr, (t, kd) => t === tag || kd === CapKind.tendril, pr), solidRoom(sph[i]!.c, sph[i]!.r));
      }
    }
    out.set(leaf.id, { leaf: lr, pitcher: pr });
  }
  return out;
}

function distToTrellis(p: Vec3): number {
  let d = 1e9;
  for (const b of BARS) d = Math.min(d, pointSegDist(p, b.a, b.b) - b.r);
  return d;
}

// ---------------------------------------------------------------- stem

/** Add the next node to an axis. Returns false if the axis has finished. */
function extendAxis(st: PlantState, axis: Axis, env: Env, col: Colliders): boolean {
  const k = axis.nodes.length;
  const prev = axis.nodes[k - 1]!;
  const rng = subRng(st.seed, axis.id * 4096 + k, 11);
  const g = st.genome, P = st.params;
  const climb = climbFactor(axis, k);
  const size = sizeFactor(axis, k);
  const L = mix(g.rosetteInternode * (0.55 + 0.45 * size), g.vineInternode, climb) * P.internode * rng.range(0.88, 1.12);
  const r = stemRadius(axis, k);
  const heading = axis.heading;
  const u = perp(heading), v = cross(heading, u);
  const maxAng = mix(0.2, 0.55, climb);
  const gap = r + WORLD.barR + 0.004;
  const held = P.support !== 0;
  const away = held ? 0 : subRng(st.seed, axis.id, 77).range(0, Math.PI * 2);
  let best: Vec3 = heading, bestScore = -1e9;
  const N = 32;
  for (let c = 0; c < N; c++) {
    let dir = heading;
    if (c > 0) {
      const ang = maxAng * Math.sqrt(rng.next()), az = rng.range(0, Math.PI * 2);
      const t = Math.tan(ang);
      dir = norm([heading[0] + (u[0] * Math.cos(az) + v[0] * Math.sin(az)) * t, heading[1] + (u[1] * Math.cos(az) + v[1] * Math.sin(az)) * t, heading[2] + (u[2] * Math.cos(az) + v[2] * Math.sin(az)) * t]);
    }
    const e = addScaled(prev.pos, dir, L);
    let s = rng.range(0, 0.04);
    s += (1.25 - 0.35 * climb) * dir[1]; // grow up, against gravity
    s += 0.5 * P.lightPull * dot(dir, env.lightDir); // lean to the light
    s -= 1.6 * (1 - dot(dir, heading)); // do not kink
    if (!held) {
      // Nothing to climb: a vine cannot hold itself up, so it trails over the moss with only its tip turned upward,
      // each stem wandering off its own way and none of them far.
      if (climb > 0) {
        s -= climb * (1.25 - 0.35 * climb) * dir[1]; // (its own weight cancels the urge to rise)
        s -= climb * 70 * Math.max(0, e[1] - terrainY(e[0], e[2]) - 0.03);
        s -= climb * 0.6 * Math.max(0, -dir[1] - 0.5); // it settles down; it does not dive
        s += 0.5 * climb * (dir[0] * Math.cos(away) + dir[2] * Math.sin(away));
        s -= 45 * Math.max(0, Math.hypot(e[0], e[2]) - 0.7);
      } else s -= 8 * Math.max(0, Math.hypot(e[0], e[2]) - 0.07);
    } else if (climb > 0) {
      const d = distToTrellis(e);
      s -= climb * 12 * Math.min(0.25, Math.abs(d - gap)); // lean on the support
      if (e[2] < WORLD.supportZ + WORLD.barR + r + 0.002) s -= 5; // stay in front of it
    } else {
      s -= 8 * Math.max(0, Math.hypot(e[0], e[2]) - 0.07); // a rosette stays over its pot
    }
    if (held) {
      s -= 6 * Math.max(0, Math.abs(e[0]) - (WORLD.supportHalfW - 0.015));
      s -= 6 * Math.max(0, e[2] - 0.12);
    }
      const pen = col.penetration(prev.pos, e, r, (tag, kd) => tag === axis.id || kd === CapKind.leaf || kd === CapKind.tendril, 0.002);
    if (pen > 0) s -= 40 + 2000 * pen;
    s -= 300 * solidPenetration(e, r + 0.002);
    if (s > bestScore) {
      bestScore = s;
      best = dir;
    }
  }
  const e = addScaled(prev.pos, best, L);
  if ((held && e[1] > archY(e[0]) + 0.02) || k >= 48) {
    axis.ended = true;
    return false;
  }
  const rate = Math.max(0.05, vigour(st.care) * P.growthRate);
  const plast = (g.plastochron * mix(0.8, 1.12, climb) * rng.range(0.9, 1.1)) / rate;
  const node: StemNode = { pos: e, radius: r, bornAt: prev.bornAt + plast, leaf: null };
  axis.heading = best;
  axis.ref = projectOff(axis.ref, best);
  const saveTime = st.time;
  node.leaf = makeLeaf(st, axis, k, node, best, col, env);
  st.time = saveTime;
  axis.nodes.push(node);
  col.add(prev.pos, e, r, axis.id);
  addLeafColliders(col, node.leaf);
  return true;
}

// ---------------------------------------------------------------- leaf

const jitter = (rng: Rng, c: RGB, a: number): RGB => [clamp(c[0] + rng.range(-a, a), 0, 1), clamp(c[1] + rng.range(-a, a), 0, 1), clamp(c[2] + rng.range(-a, a), 0, 1)];

function makeLeaf(st: PlantState, axis: Axis, k: number, node: StemNode, stemDir: Vec3, col: Colliders, env: Env): LeafOrgan {
  const id = st.nextId++;
  const rng = subRng(st.seed, id, 21);
  const g = st.genome, P = st.params;
  const climb = climbFactor(axis, k);
  const size = sizeFactor(axis, k);
  const length = g.leafLength * size * P.leafSize * mix(0.82, 1.15, climb) * rng.range(0.9, 1.1);
  const r0 = mix(0.0007, 0.0015, size);
  const shape: LeafShape = {
    length,
    width: length * g.leafAspect * rng.range(0.92, 1.08),
    petiole: g.leafPetiole,
    widest: rng.range(0.42, 0.6),
    // a long blade is heavy and hangs further than a short one, and no two leaves arch or roll alike
    droop: g.leafDroop * rng.range(0.68, 1.34) * mix(0.86, 1.18, size),
    twist: rng.range(-0.4, 0.4),
    trough: rng.range(0.18, 0.36),
    wave: g.leafWave * rng.range(0.6, 1.4),
    waveFreq: rng.range(2, 4),
    clasp: node.radius * 2.6,
    tipRadius: r0,
    phase: rng.range(0, 6.28),
  };
  const az0 = axis.phase0 + k * g.divergence;
  const el0 = mix(0.42, 0.6, climb) + rng.range(-0.19, 0.19);
  let best: LeafPlacement | null = null, bestScore = -1e9, bestClear = false;
  const tag = leafTag(id);
  // Try the leaf's natural position first, then swing and tilt it further afield, and if it still cuts through
  // something, grow a smaller leaf: a crowded leaf in life stays small or turns aside, it does not pass through.
  const NEAR_AZ = [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.35, -1.35], FAR_AZ = [1.8, -1.8, 2.3, -2.3];
  const fullLength = shape.length, fullWidth = shape.width;
  search: for (const sc of [1, 0.8, 0.62]) {
    shape.length = fullLength * sc;
    shape.width = fullWidth * sc;
    for (const pass of [0, 1]) {
      for (const daz of pass === 0 ? NEAR_AZ : NEAR_AZ.concat(FAR_AZ)) {
        for (const del of pass === 0 ? [0, 0.2, -0.2] : [0.42, -0.42, 0.65]) {
          const radial = norm(rotateAxis(axis.ref, stemDir, az0 + daz));
          const el = el0 + del;
          const dir = norm([radial[0] * Math.cos(el) + stemDir[0] * Math.sin(el), radial[1] * Math.cos(el) + stemDir[1] * Math.sin(el), radial[2] * Math.cos(el) + stemDir[2] * Math.sin(el)]);
          const place: LeafPlacement = { anchor: addScaled(node.pos, radial, node.radius * 0.7), dir, side: norm(cross(stemDir, radial)), stemDir };
          let s = -1.2 * Math.abs(daz) - 0.8 * Math.abs(del) + 0.35 * P.lightPull * dot(dir, env.lightDir) - 6 * (1 - sc);
          let clear = true;
          for (const [a, b, r, j] of bladeCapsules(shape, place)) {
            // solid things: pitchers, stems and the trellis. The blade leaves its own stem, so its first stretch is exempt.
            const hard = col.penetration(a, b, r, (t, kd) => kd === CapKind.leaf || kd === CapKind.tendril || (t === axis.id && j < 2), 0.0015);
            if (hard > 0) {
              s -= 30 + 800 * hard;
              clear = false;
            }
            // other blades and tendrils give way a little, so they only count against the position
            s -= 60 * col.crowding(a, b, r, (t, kd) => (kd !== CapKind.leaf && kd !== CapKind.tendril) || t === tag, 0);
            const sp = Math.max(solidPenetration(b, r + 0.002), solidPenetration([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], r + 0.002), j >= 2 ? solidPenetration(a, r + 0.002) : 0);
            if (sp > 0) {
              s -= 400 * sp;
              if (sp > 0.003) clear = false;
            }
          }
          if (s > bestScore) {
            bestScore = s;
            best = place;
            bestClear = clear;
          }
        }
      }
      if (bestClear) break search;
    }
    // nothing clear at this size: forget the compromise and try smaller
    if (sc > 0.62) {
      best = null;
      bestScore = -1e9;
    }
  }
  const place = best!;
  const look: LeafLook = {
    top: jitter(rng, g.palette.leaf, 0.025),
    under: jitter(rng, g.palette.leafUnder, 0.025),
    midrib: g.palette.midrib,
    gloss: rng.range(0.4, 0.8),
    seed: rng.int(997),
  };
  const growDays = rng.range(5.5, 7.5);
  const dieAt = node.bornAt + g.leafLife * rng.range(0.9, 1.15) * mix(0.6, 1, size) * mix(1.7, 1, climb);
  const leaf: LeafOrgan = {
    id,
    row: takeRow(st),
    bornAt: node.bornAt,
    growDays,
    dieAt,
    shedAt: dieAt + LEAF_SENESCE_DAYS + rng.range(2, 5),
    anchor: place.anchor,
    dir: place.dir,
    side: place.side,
    stemDir,
    shape,
    look,
    tendril: null,
  };
  leaf.tendril = makeTendril(st, axis, k, leaf, col, rng, climb, size);
  const p = leaf.tendril?.pitcher;
  if (p && leaf.shedAt < p.dieAt + PITCHER_SENESCE_DAYS + 2) leaf.shedAt = p.dieAt + PITCHER_SENESCE_DAYS + 2;
  if (p && leaf.dieAt < p.dieAt - 2) leaf.dieAt = Math.min(leaf.shedAt - LEAF_SENESCE_DAYS - 1, p.dieAt + 1);
  return leaf;
}

// ---------------------------------------------------------------- tendril + pitcher

/**
 * Ease a tendril's course out of whatever it passes through: other organs, the trellis, the soil and the pot, and the
 * body of its own pitcher. The two ends stay put, and a coil stays wrapped round its bar.
 */
function clearTendril(pts: Vec3[], r: number, col: Colliders, ownPitcher: { c: Vec3; r: number }[], coil: [number, number] | null, freeEnd = false): void {
  const n = pts.length;
  const last = freeEnd ? n : n - 1;
  const held = (k: number): boolean => !!coil && k >= coil[0] && k <= coil[1];
  // the push that would clear a point on the course, near control point k
  const pushAt = (q: Vec3, k: number): Vec3 => {
    const push: Vec3 = [0, 0, 0];
    // near its two ends it is among its own leaf and pitcher, which are not obstacles
    const o = col.pushOut(q, r, (_t, kd) => kd === CapKind.leaf && k < 2, 0.0015);
    if (o) { push[0] += o[0]; push[1] += o[1]; push[2] += o[2]; }
    if (k < n - 2 && ownPitcher.length) {
      for (const sp of ownPitcher) {
        const dx = q[0] - sp.c[0], dy = q[1] - sp.c[1], dz = q[2] - sp.c[2];
        const d = Math.hypot(dx, dy, dz), need = sp.r + r + 0.001;
        if (d < need && d > 1e-6) { push[0] += (dx / d) * (need - d); push[1] += (dy / d) * (need - d); push[2] += (dz / d) * (need - d); }
      }
    }
    // out of the soil, the shelf or the pot wall: straight up is always a way out
    for (let i = 0; i < 4; i++) {
      const sink = solidPenetration([q[0] + push[0], q[1] + push[1], q[2] + push[2]], r + 0.0015);
      if (sink <= 0) break;
      push[1] += sink;
    }
    return push;
  };
  const midOf = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (let it = 0; it < 70; it++) {
    if (it > 0) {
      // keep the line fair where it was pushed about
      for (let k = 1; k < n - 1; k++) {
        const q = pts[k]!, a = pts[k - 1]!, b = pts[k + 1]!;
        if (held(k)) continue;
        pts[k] = [mix(q[0], (a[0] + b[0]) / 2, 0.2), mix(q[1], (a[1] + b[1]) / 2, 0.2), mix(q[2], (a[2] + b[2]) / 2, 0.2)];
      }
    }
    let moved = false;
    for (let k = 1; k < last; k++) {
      const q = pts[k]!;
      if (held(k)) continue;
      // the stretches either side matter as much as the point itself
      const p0 = pushAt(q, k), p1 = pushAt(midOf(pts[k - 1]!, q), k), p2 = k + 1 < n ? pushAt(midOf(q, pts[k + 1]!), k) : p0;
      const push: Vec3 = [p0[0] + 0.6 * (p1[0] + p2[0]), p0[1] + 0.6 * (p1[1] + p2[1]), p0[2] + 0.6 * (p1[2] + p2[2])];
      if (Math.hypot(push[0], push[1], push[2]) > 1e-5) {
        moved = true;
        pts[k] = [q[0] + push[0], q[1] + push[1], q[2] + push[2]];
      }
    }
    if (!moved) break;
  }
}

function yawFrame(o: Vec3, f: Vec3): Frame {
  return { o, x: [f[2], 0, -f[0]], y: [0, 1, 0], z: [f[0], 0, f[2]] };
}

/**
 * The trellis bar a tendril running from T to B would meet: the one it can take in on its way without needing more
 * length than it has to spare. Null if none is within reach. A tendril that meets a bar grips it and winds round.
 */
function barInReach(BARS: Capsule[], T: Vec3, B: Vec3, spare: number): { bar: Capsule; Q: Vec3 } | null {
  const D = dist(T, B);
  const M: Vec3 = [(T[0] + B[0]) / 2, (T[1] + B[1]) / 2, (T[2] + B[2]) / 2];
  let bestCost = D + spare * 1.2 + 0.03;
  let out: { bar: Capsule; Q: Vec3 } | null = null;
  for (const b of BARS) {
    const q = closestOnSeg(M, b.a, b.b);
    const cost = dist(T, q) + dist(q, B);
    if (cost < bestCost && dist(T, q) > 0.025 && dist(q, B) > 0.03) {
      // not at a joint: where another bar crosses this one there is no room for a coil
      const ax = norm(sub(b.b, b.a));
      let joint = false;
      for (const o of BARS) {
        if (o === b || Math.abs(dot(norm(sub(o.b, o.a)), ax)) > 0.95) continue;
        if (dist(q, closestOnSeg(q, o.a, o.b)) < 0.024) {
          joint = true;
          break;
        }
      }
      if (joint) continue;
      bestCost = cost;
      out = { bar: b, Q: q };
    }
  }
  return out;
}

function makeTendril(st: PlantState, axis: Axis, k: number, leaf: LeafOrgan, col: Colliders, rng: Rng, climb: number, size: number): TendrilOrgan {
  const g = st.genome, P = st.params;
  const m = leafMidrib(leaf.shape, leafPlacement(leaf), FULL);
  const T = m.p[m.p.length - 1]!, dT = m.d[m.d.length - 1]!;
  const upper = climb > 0.6;
  const Lt = leaf.shape.length * g.tendrilFactor * mix(0.8, 1.3, climb) * rng.range(0.85, 1.15);
  const r0 = leaf.shape.tipRadius, r1 = r0 * 1.3;
  // the plant's mutation gene decides whether this pitcher is a sport
  const mut = rollMutation(subRng(st.seed, st.nextId, 91), (g.mutation ?? 0) * (P.mutation ?? 1));
  const H0 = (mut ? mut.scale : 1) * mix(g.lowerPitcher, g.upperPitcher, climb) * Math.pow(size, 0.85) * P.pitcherSize * (0.82 + 0.22 * st.care.food) * rng.range(0.88, 1.12);
  const pid = st.nextId++;
  const root = axis.nodes.length ? axis.nodes[0]!.pos : leaf.anchor;
  const outward = norm([T[0] - root[0] + 1e-4, 0, T[2] - root[2] + 1e-4]);
  const dry = st.care.mist < 0.12 && k > 2;

  let chosen: { shape: PitcherShape; frame: Frame; len: number } | null = null;
  if (!dry) {
    for (const sc of [1, 0.8, 0.64]) {
      const shape = makePitcherShape(subRng(st.seed, pid, 77), g.traits, { upper, upperness: climb, height: H0 * sc, tendrilRadius: r1, family: mut?.family, lid: mut?.lid });
      const local = pitcherSpheres(shape, { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
      // its own leaf is not among the colliders yet
      const own = new Colliders();
      for (const [a, b, r] of bladeCapsules(leaf.shape, leafPlacement(leaf))) own.add(a, b, r, 0, CapKind.leaf);
      const rmax = Math.max(...local.map((s) => s.r));
      let bestScore = -1e9;
      for (let c = 0; c < 56; c++) {
        const ang = rng.range(0, Math.PI * 2);
        const rho = Lt * (upper ? rng.range(0.05, 0.5) : rng.range(0.08, 1.1));
        const bx = T[0] + Math.cos(ang) * rho, bz = T[2] + Math.sin(ang) * rho;
        // lower pitchers face the leaf tip, upper pitchers face away from it
        let f: Vec3 = rho > 0.004 ? norm([T[0] - bx, 0, T[2] - bz]) : outward;
        if (upper) f = [-f[0], 0, -f[2]];
        f = norm(rotateAxis(f, [0, 1, 0], rng.range(-0.45, 0.45)));
        const probe = yawFrame([bx, 0, bz], f);
        const mid = framePoint(probe, [0, 0, local[3]!.c[2]]);
        let by: number, rest = false;
        const surf = restingSurface(mid[0], mid[2], rmax);
        if (!upper) {
          // a lower pitcher sits in the moss if its tendril can reach down to it; otherwise it hangs
          if (T[1] - surf < Lt * 0.95) {
            by = surf + 0.004 + shape.height * 0.015;
            rest = true;
          } else {
            by = Math.max(T[1] - Lt * rng.range(0.55, 0.92), surf + 0.012);
          }
        } else {
          by = T[1] - Lt * rng.range(0.3, 0.85);
        }
        const B: Vec3 = [bx, by, bz];
        if (solidPenetration(B, r1) > 0.002) continue;
        const D = dist(T, B);
        if (D > Lt * (rest ? 2.4 : 0.94) || D < Lt * 0.18) continue;
        if (B[1] > T[1] - shape.height * 0.25) continue; // must hang below the leaf tip
        const frame = yawFrame(B, f);
        const sph = local.map((s) => ({ c: framePoint(frame, s.c), r: s.r }));
        let bad = false, crowd = 0;
        for (let i = 0; i < sph.length && !bad; i++) {
          const s = sph[i]!;
          if (solidPenetration(s.c, s.r) > 0.0015) bad = true;
          if (i + 1 < sph.length) {
            const rr = Math.max(s.r, sph[i + 1]!.r);
            if (col.penetration(s.c, sph[i + 1]!.c, rr, () => false, 0.003) > 0 || own.penetration(s.c, sph[i + 1]!.c, rr, () => false, 0.002) > 0) bad = true;
            else crowd += col.crowding(s.c, sph[i + 1]!.c, rr, () => false, 0.02);
          }
        }
        if (bad) continue;
        let s = rng.range(0, 0.3) + (rest ? 3 : 0) - (rest ? 0.6 : 2) * Math.abs(D / Lt - 0.62) - 25 * crowd + 1.2 * bz;
        s -= 1.5 * Math.max(0, Math.abs(bx) - 0.3);
        if (!upper && !rest) s -= 2 * (by - surf);
        // a climbing tendril feels for something to hold: a place where it would meet a bar on the way is preferred
        if (upper && barInReach(barsOf(st), T, B, Math.max(0, Math.max(Lt, D * 1.1) - D))) s += 1.4;
        if (s > bestScore) {
          bestScore = s;
          chosen = { shape, frame, len: Math.max(Lt, D * 1.1) };
        }
      }
      if (chosen) break;
    }
  }

  if (!chosen) {
    // no room (or air too dry): the tendril hangs with a dry curl and no pitcher
    const end = add(T, add(scale(dT, Lt * 0.25), [0, -Lt * 0.35, 0]));
    const pts: Vec3[] = [];
    for (let i = 0; i <= 8; i++) pts.push(bezier(T, addScaled(T, dT, Lt * 0.2), add(end, [0, Lt * 0.12, 0]), end, i / 8));
    clearTendril(pts, r0, col, [], null, true);
    return { pts, r0, r1: r0 * 0.6, coiled: false, pitcher: null };
  }

  const { shape, frame } = chosen;
  const B = frame.o;
  const e = frameDir(frame, [0, Math.cos(shape.bendAngle), -shape.hip * Math.sin(shape.bendAngle)]);
  const D = dist(T, B);
  const slack = Math.max(0, chosen.len - D);
  let pts: Vec3[] = [];
  let coiled = false;
  let coilAt: [number, number] | null = null;

  // an upper tendril coils round a trellis bar if one is within reach
  let bar: Capsule | null = null, Q: Vec3 = [0, 0, 0];
  const hold = upper ? barInReach(barsOf(st), T, B, slack) : null;
  if (hold) {
    bar = hold.bar;
    Q = hold.Q;
  }
  if (bar) {
    const ax = norm(sub(bar.b, bar.a));
    const Rh = bar.r + r1 + 0.0008;
    const u0 = projectOff(sub(T, Q), ax), v0 = cross(ax, u0);
    const turns = rng.range(1.4, 2.1), thMax = turns * Math.PI * 2;
    const dirSign = dot(sub(B, T), ax) >= 0 ? 1 : -1;
    const pitch = 0.011 * turns * dirSign;
    const helix: Vec3[] = [];
    const steps = Math.ceil(thMax / (Math.PI / 4));
    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * thMax;
      const c = Math.cos(th) * Rh, s2 = Math.sin(th) * Rh, al = pitch * (i / steps - 0.5);
      helix.push([Q[0] + ax[0] * al + u0[0] * c + v0[0] * s2, Q[1] + ax[1] * al + u0[1] * c + v0[1] * s2, Q[2] + ax[2] * al + u0[2] * c + v0[2] * s2]);
    }
    const h0 = helix[0]!, h1 = helix[helix.length - 1]!;
    const t0 = norm(sub(helix[1]!, h0)), t1 = norm(sub(h1, helix[helix.length - 2]!));
    const d0 = dist(T, h0), d1 = dist(h1, B);
    for (let i = 0; i < 6; i++) pts.push(bezier(T, addScaled(T, dT, d0 * 0.4), addScaled(h0, t0, -d0 * 0.35), h0, i / 6));
    coilAt = [pts.length, pts.length + helix.length - 1];
    pts = pts.concat(helix);
    for (let i = 1; i <= 8; i++) pts.push(bezier(h1, addScaled(h1, t1, d1 * 0.35), add(addScaled(B, e, -d1 * 0.4), [0, -slack * 0.3, 0]), B, i / 8));
    coiled = true;
  } else {
    const sag: Vec3 = [0, -slack * 0.55, 0];
    const c1 = add(addScaled(T, dT, D * 0.38 + slack * 0.15), sag);
    const c2 = add(addScaled(B, e, -(D * 0.3 + slack * 0.15)), sag);
    const n = upper ? 24 : 12;
    // With nothing to hold, a tendril hangs free. It does not wind itself into a coil in mid-air; now and then one
    // makes a single loose curl all the same, as they do.
    const loop = upper && rng.chance(0.15);
    const side = norm(cross(sub(B, T), [0.3, 1, 0.2]));
    const loopR = rng.range(0.006, 0.011), loopTurns = rng.range(0.9, 1.1);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      let p = bezier(T, c1, c2, B, t);
      if (loop && t > 0.3 && t < 0.78) {
        const tt = (t - 0.3) / 0.48, win = Math.pow(Math.sin(Math.PI * tt), 1.5);
        const th = tt * loopTurns * Math.PI * 2;
        const tan = norm(sub(bezier(T, c1, c2, B, t + 0.01), p));
        const u2 = projectOff(side, tan), v2 = cross(tan, u2);
        p = add(p, add(scale(u2, loopR * win * (1 - Math.cos(th))), scale(v2, loopR * win * Math.sin(th))));
      }
      pts.push(p);
    }
    coiled = loop;
  }
  pts[0] = [T[0], T[1], T[2]];
  pts[pts.length - 1] = [B[0], B[1], B[2]];
  clearTendril(pts, r1, col, pitcherSpheres(shape, frame), coilAt);

  const prng = subRng(st.seed, pid, 78);
  const look = makePitcherLook(prng, g.palette, g.traits, { upper, upperness: climb, height: shape.height, tendrilRadius: r1, pattern: mut?.pattern, hueShift: mut?.hueShift, theme: mut?.theme });
  const startAt = leaf.bornAt + leaf.growDays * 0.95;
  const growDays = prng.range(8, 11) * mix(0.7, 1, size);
  const openAt = startAt + growDays + prng.range(0.5, 1.5);
  const pitcher: PitcherOrgan = {
    id: pid,
    row: takeRow(st),
    name: pitcherName(st.seed, pid),
    upper,
    mutant: !!mut,
    shape,
    look,
    frame,
    startAt,
    growDays,
    openAt,
    dieAt: openAt + g.pitcherLife * prng.range(0.85, 1.2) * mix(0.7, 1, size),
    fed: [],
  };
  return { pts, r0, r1, coiled, pitcher };
}

// ---------------------------------------------------------------- branching and flowering

function considerBranching(st: PlantState, env: Env, col: Colliders): void {
  const P = st.params;
  const main = st.axes[0]!;
  // growing shoots at once, and stems in total (old bare stems stay as woody framework)
  const maxActive = P.branching >= 1.6 ? 3 : P.branching < 0.2 ? 1 : 2;
  const active = st.axes.filter((a) => !a.ended).length;
  if (active >= maxActive || st.axes.length >= 7) return;
  if (main.nodes.length < main.rosetteNodes + 5 || st.care.health < 0.5) return;
  const rng = subRng(st.seed, Math.round(st.time * 4), 31);
  // a plant with no growing tip left renews itself promptly
  if (!rng.chance(active === 0 ? 1 : clamp01(0.4 * P.branching))) return;
  const hasBasal = st.axes.some((a) => a.kind === 'basal');
  if (!hasBasal || rng.chance(0.25)) {
    // a basal shoot: pick the freest spot on the soil near the crown
    let best: Vec3 | null = null, bestS = -1e9;
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2 + rng.range(0, 0.5), rad = rng.range(0.035, 0.06);
      const p: Vec3 = [Math.cos(ang) * rad, 0.003, Math.sin(ang) * rad];
      const s = -col.crowding(p, add(p, [0, 0.06, 0]), 0.012, () => false, 0.01) * 50 + 0.5 * p[2] + rng.range(0, 0.1);
      if (s > bestS) {
        bestS = s;
        best = p;
      }
    }
    const p = best!;
    const heading = norm([p[0] * 2.2, 1, p[2] * 2.2]);
    startAxis(st, 'basal', p, heading, Math.max(4, Math.round(st.genome.rosetteNodes * 0.55)), 0.38, col, env);
  } else {
    const lo = main.rosetteNodes + 2, hi = main.nodes.length - 4;
    if (hi <= lo) return;
    const k = lo + rng.int(hi - lo);
    const n = main.nodes[k]!, prev = main.nodes[k - 1]!;
    const stemDir = norm(sub(n.pos, prev.pos));
    let best: Vec3 | null = null, bestS = -1e9;
    for (let i = 0; i < 8; i++) {
      const radial = norm(rotateAxis(perp(stemDir), stemDir, (i / 8) * Math.PI * 2));
      const h = norm(add(scale(radial, 0.75), scale(stemDir, 0.65)));
      const tipP = addScaled(n.pos, h, 0.08);
      const s = -col.crowding(n.pos, tipP, 0.01, (t) => t === main.id, 0.01) * 50 + 0.6 * radial[2] - 300 * solidPenetration(tipP, 0.01) + rng.range(0, 0.1);
      if (s > bestS) {
        bestS = s;
        best = h;
      }
    }
    const h = best!;
    startAxis(st, 'branch', addScaled(n.pos, projectOff(h, stemDir), n.radius), h, 3, 0.6, col, env);
  }
}

function considerFlowering(st: PlantState): void {
  if (st.time < st.nextFlowerAt || st.care.health < 0.6) return;
  const rng = subRng(st.seed, Math.round(st.time), 41);
  const cands = st.axes.filter((a) => a.nodes.length >= a.rosetteNodes + 9);
  if (cands.length === 0) return;
  const axis = cands.find((a) => !a.ended) ?? cands[0]!;
  // the last node the tip has actually reached
  let k = axis.nodes.length - 1;
  while (k > 1 && axis.nodes[k]!.bornAt > st.time) k--;
  const n = axis.nodes[k]!, prev = axis.nodes[k - 1]!;
  const stemDir = norm(sub(n.pos, prev.pos));
  const dir = norm([stemDir[0] * 0.4 + rng.range(-0.15, 0.15), 1, stemDir[2] * 0.4 + 0.3]);
  axis.flowers.push({ id: st.nextId++, row: takeRow(st), bornAt: st.time, node: k, dir, length: rng.range(0.24, 0.34), count: Math.round(rng.range(46, 70)), seed: rng.int(100000) });
  st.nextFlowerAt = st.time + FLOWER_GROW_DAYS + FLOWER_BLOOM_DAYS + FLOWER_FADE_DAYS + rng.range(30, 55);
}

// ---------------------------------------------------------------- stepping

/** Advance the plant by `days`. Deterministic for a given state, params and care history. */
export function advance(st: PlantState, days: number, env: Env = DEFAULT_ENV): void {
  let remaining = days;
  let col: Colliders | null = null;
  const colliders = (): Colliders => (col ??= buildColliders(st));
  while (remaining > 1e-9) {
    const dt = Math.min(0.25, remaining);
    remaining -= dt;
    const before = st.time;
    st.time += dt;
    drainCare(st.care, dt);
    // until a pitcher has opened there is nothing to feed, so the plant lives on its seed reserve
    if (st.care.food < 0.45 && !allPitchers(st).some((x) => x.pitcher.openAt <= st.time)) st.care.food = 0.45;
    for (const axis of st.axes) {
      let guard = 0;
      while (!axis.ended && axis.nodes[axis.nodes.length - 1]!.bornAt <= st.time && guard++ < 8) {
        if (!extendAxis(st, axis, env, colliders())) break;
      }
    }
    if (st.time >= st.nextBranchCheck) {
      st.nextBranchCheck = st.time + 6;
      considerBranching(st, env, colliders());
    }
    considerFlowering(st);
    // neglect: a badly kept plant drops its oldest leaves early
    if (st.care.health < 0.3 && Math.floor(st.time / 2) !== Math.floor(before / 2)) {
      let oldest: LeafOrgan | null = null;
      for (const l of allLeaves(st)) if (l.bornAt + l.growDays < st.time && l.dieAt > st.time + 1 && (!oldest || l.bornAt < oldest.bornAt)) oldest = l;
      if (oldest) {
        oldest.dieAt = st.time + 1;
        oldest.shedAt = Math.min(oldest.shedAt, oldest.dieAt + LEAF_SENESCE_DAYS + 3);
        const p = oldest.tendril?.pitcher;
        if (p) p.dieAt = Math.min(p.dieAt, st.time + 0.5);
      }
    }
  }
  prune(st);
}

/** Forget long-shed leaves once there are very many, to bound memory and the look table. */
function prune(st: PlantState): void {
  let count = 0;
  for (const a of st.axes) for (const n of a.nodes) if (n.leaf) count++;
  if (count <= 280) return;
  const shed: { n: StemNode; at: number }[] = [];
  for (const a of st.axes) for (const n of a.nodes) if (n.leaf && n.leaf.shedAt < st.time) shed.push({ n, at: n.leaf.shedAt });
  shed.sort((x, y) => x.at - y.at);
  for (let i = 0; i < shed.length && count > 240; i++, count--) shed[i]!.n.leaf = null;
}

// ---------------------------------------------------------------- queries and actions

export function allLeaves(st: PlantState): LeafOrgan[] {
  const out: LeafOrgan[] = [];
  for (const a of st.axes) for (const n of a.nodes) if (n.leaf) out.push(n.leaf);
  return out;
}
export function allPitchers(st: PlantState): { pitcher: PitcherOrgan; leaf: LeafOrgan }[] {
  const out: { pitcher: PitcherOrgan; leaf: LeafOrgan }[] = [];
  for (const l of allLeaves(st)) if (l.tendril?.pitcher) out.push({ pitcher: l.tendril.pitcher, leaf: l });
  return out;
}
/** Pitchers that exist (bud or later, not yet shed) at time t. */
export function livePitchers(st: PlantState, t = st.time): { pitcher: PitcherOrgan; leaf: LeafOrgan }[] {
  return allPitchers(st).filter(({ pitcher, leaf }) => t >= pitcher.startAt && t < leaf.shedAt);
}
export function findPitcher(st: PlantState, id: number): { pitcher: PitcherOrgan; leaf: LeafOrgan } | null {
  return allPitchers(st).find((x) => x.pitcher.id === id) ?? null;
}

/** Give a pitcher an insect. Only a mature pitcher accepts one, and only every few days. */
export function feedPitcher(st: PlantState, id: number): boolean {
  const f = findPitcher(st, id);
  if (!f || !canFeed(f.pitcher, st.time)) return false;
  f.pitcher.fed.push(st.time);
  f.pitcher.dieAt += 2.5;
  if (f.leaf.shedAt < f.pitcher.dieAt + PITCHER_SENESCE_DAYS + 2) f.leaf.shedAt = f.pitcher.dieAt + PITCHER_SENESCE_DAYS + 2;
  st.care.food = clamp01(st.care.food + 0.3);
  st.fedCount++;
  return true;
}

export type PlantStage = 'seedling' | 'rosette' | 'young vine' | 'climbing vine' | 'trailing vine' | 'flowering vine';
export function plantStage(st: PlantState, t = st.time): PlantStage {
  const main = st.axes[0]!;
  let reached = 0;
  for (const n of main.nodes) if (n.bornAt <= t) reached++;
  for (const a of st.axes) for (const f of a.flowers) if (t >= f.bornAt && t < f.bornAt + FLOWER_GROW_DAYS + FLOWER_BLOOM_DAYS) return 'flowering vine';
  if (reached < 5) return 'seedling';
  if (reached < main.rosetteNodes + 2) return 'rosette';
  if (reached < main.rosetteNodes + 10) return 'young vine';
  return st.params.support === 0 ? 'trailing vine' : 'climbing vine';
}
