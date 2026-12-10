// Turns engine state at a given time into mesh data, organ by organ.
// Pure TypeScript: the same code can feed three.js or another engine.
import { type Frame, type Vec3, clamp01, dist, mix, norm, sub } from '../core/vec';
import { buildFlowerSpike } from '../geom/flower';
import { buildLeaf, leafMidrib } from '../geom/leaf';
import { encodeFlowerLook, encodeLeafLook, encodePitcherLook, encodeStemLook, LOOK_ROW_FLOATS } from '../geom/look';
import { MeshBuilder, Part } from '../geom/mesh';
import { type PitcherAnchors, buildPitcher } from '../geom/pitcher';
import { buildTube, smoothPath } from '../geom/tube';
import { axisTip, flowerPose, leafPose, leafSenescence, pitcherPose, pitcherSenescence, tendrilGrow } from '../engine/timeline';
import type { Axis, FlowerOrgan, LeafOrgan, PlantState } from '../engine/types';

/** Sway weight of the stem at a point: low near the soil, a little more up the vine. */
export function stemSway(pos: Vec3): number {
  const h = Math.max(0, pos[1]);
  return 0.12 * Math.pow(h / 0.3, 1.2) + (h > 0.05 ? 0.05 : 0);
}

const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** Where a leaf unit's parts are right now (world space). */
export interface LeafUnitAnchors {
  leafTip: Vec3;
  pitcherBase: Vec3 | null;
  pitcher: PitcherAnchors | null;
}

/** Current placement of a pitcher: its final frame, shifted while the tendril is still extending. */
export function pitcherFrameAt(leaf: LeafOrgan, t: number): { frame: Frame; tip: Vec3; tg: number } | null {
  const td = leaf.tendril;
  if (!td) return null;
  const lp = leafPose(leaf, t);
  const m = leafMidrib(leaf.shape, { anchor: leaf.anchor, dir: leaf.dir, side: leaf.side, stemDir: leaf.stemDir }, lp);
  const tip = m.p[m.p.length - 1]!;
  const tg = tendrilGrow(leaf, t);
  const T = td.pts[0]!, B = td.pts[td.pts.length - 1]!;
  const o: Vec3 = [tip[0] + (B[0] - T[0]) * tg, tip[1] + (B[1] - T[1]) * tg, tip[2] + (B[2] - T[2]) * tg];
  const p = td.pitcher;
  const frame: Frame = p ? { o, x: p.frame.x, y: p.frame.y, z: p.frame.z } : { o, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  return { frame, tip, tg };
}

/** Leaf blade (sheet) with its tendril and pitcher (solid). */
export function buildLeafUnit(solid: MeshBuilder, sheet: MeshBuilder, leaf: LeafOrgan, t: number): LeafUnitAnchors {
  const lp = leafPose(leaf, t);
  const base = stemSway(leaf.anchor);
  const tipW = base + 0.5 + 2.2 * (leaf.shape.length / 0.2) * mix(0.3, 1, lp.grow);
  const a = buildLeaf(sheet, leaf.shape, { anchor: leaf.anchor, dir: leaf.dir, side: leaf.side, stemDir: leaf.stemDir }, lp, leaf.row, { base, tip: tipW });
  const td = leaf.tendril;
  const out: LeafUnitAnchors = { leafTip: a.tip, pitcherBase: null, pitcher: null };
  if (!td) return out;
  const tg = tendrilGrow(leaf, t);
  if (tg <= 0) return out;
  const T = td.pts[0]!;
  const ctrl: Vec3[] = td.pts.map((p) => [a.tip[0] + (p[0] - T[0]) * tg, a.tip[1] + (p[1] - T[1]) * tg, a.tip[2] + (p[2] - T[2]) * tg]);
  const path = smoothPath(ctrl, td.coiled ? 2 : 3);
  const n = path.length;
  const p = td.pitcher;
  const resting = !!p && !p.upper;
  // sway: from the leaf tip's weight toward the pitcher's. A coil gripping a bar barely moves.
  const endW = !p ? tipW + 0.8 : resting ? 0.06 : td.coiled ? 0.35 : tipW + 0.7;
  const coilGrip = td.coiled && !!p;
  const rs = mix(0.55, 1, tg);
  const radii = path.map((_, k) => mix(td.r0, td.r1, k / (n - 1)) * rs);
  const B = path[n - 1]!;
  buildTube(solid, path, radii, {
    part: Part.tendril,
    sides: 6,
    organRow: leaf.row,
    sway: (k) => {
      const u = k / (n - 1);
      const w = mix(tipW, endW, u * u * (3 - 2 * u));
      return coilGrip ? w * (1 - 0.85 * Math.pow(Math.sin(Math.PI * u), 2)) : w;
    },
    cap: !p,
  });
  out.pitcherBase = B;
  if (p && t >= p.startAt - 0.5) {
    const pose = pitcherPose(p, t);
    const big = p.shape.height > 0.085;
    const frame: Frame = { o: B, x: p.frame.x, y: p.frame.y, z: p.frame.z };
    out.pitcher = buildPitcher(solid, p.shape, pose, frame, big ? { radial: 40, rings: 30 } : { radial: 32, rings: 24 }, p.row, { weight: endW, rigid: resting ? 1.5 : 7 });
  }
  return out;
}

/** Points of an axis up to its growing tip at time t. Each span depends only on nodes that already existed when it was laid down. */
/** Stations along a long internode: closer together near the nodes so their swelling is resolved. */
const SPAN_U = [0.09, 0.3, 0.5, 0.7, 0.91, 1];
const SPAN_NODE = [0.5, 0, 0, 0, 0.5, 1];

/**
 * Points of an axis up to its growing tip at time t. Each span depends only on nodes that already existed when it was laid down.
 * `node` is 1 at a leaf node and 0 along the internode.
 */
export function axisPath(axis: Axis, t: number): { pts: Vec3[]; radii: number[]; born: number[]; node: number[] } | null {
  const tip = axisTip(axis, t);
  if (tip < 0) return null;
  const nodes = axis.nodes;
  const pts: Vec3[] = [], radii: number[] = [], born: number[] = [], node: number[] = [];
  const kMax = Math.min(nodes.length - 1, Math.floor(tip));
  const frac = tip - kMax;
  const push = (p: Vec3, r: number, b: number, nd: number): void => {
    pts.push(p);
    radii.push(r);
    born.push(b);
    node.push(nd);
  };
  push(nodes[0]!.pos, nodes[0]!.radius, nodes[0]!.bornAt, 0.3);
  const spans = frac > 1e-4 && kMax + 1 < nodes.length ? kMax + 1 : kMax;
  for (let k = 0; k < spans; k++) {
    const a = nodes[k]!, b = nodes[k + 1]!;
    const L = dist(a.pos, b.pos);
    const d1 = norm(sub(b.pos, a.pos));
    const d0 = k > 0 ? norm(sub(a.pos, nodes[k - 1]!.pos)) : d1;
    const long = L > 0.02;
    const us = long ? SPAN_U : [1];
    const uEnd = k < kMax ? 1 : frac;
    for (let s = 0; s < us.length; s++) {
      const u = Math.min(uEnd, us[s]!);
      // cubic Hermite with one-sided tangents (known as soon as the span exists)
      const u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      const p: Vec3 = [0, 0, 0];
      for (let i = 0; i < 3; i++) p[i] = h00 * a.pos[i]! + h10 * L * d0[i]! + h01 * b.pos[i]! + h11 * L * d1[i]!;
      const nd = u < us[s]! ? 0 : long ? SPAN_NODE[s]! : 0.3;
      push(p, mix(a.radius, b.radius, u) * (long ? 1 + 0.2 * nd : 1), mix(a.bornAt, b.bornAt, u), nd);
      if (u >= uEnd) break;
    }
  }
  return { pts, radii, born, node };
}

export function buildAxis(solid: MeshBuilder, axis: Axis, t: number): void {
  const path = axisPath(axis, t);
  if (!path) return;
  let { pts, radii, born, node } = path;
  if (pts.length < 2) {
    // a seedling that has not grown a span yet: a tiny stub so the first leaf has a stem
    const p0 = pts[0]!;
    pts = [[p0[0], p0[1] - 0.004, p0[2]], p0];
    radii = [radii[0]!, radii[0]!];
    born = [born[0]!, born[0]!];
    node = [0, 0];
  }
  const n = pts.length;
  // young tissue near the tip is slimmer
  const rr = radii.map((r, k) => r * mix(0.55, 1, clamp01((t - born[k]!) / 8)));
  buildTube(solid, pts, rr, { part: Part.stem, sides: 10, organRow: axis.row, vPerMetre: 1, localX: (k) => born[k]!, localY: (k) => node[k]!, sway: (k) => stemSway(pts[k]!), cap: true });
  void n;
}

export function buildFlower(solid: MeshBuilder, sheet: MeshBuilder, axis: Axis, f: FlowerOrgan, t: number): void {
  const pose = flowerPose(f, t);
  if (!pose.visible) return;
  const node = axis.nodes[f.node]!;
  buildFlowerSpike(solid, sheet, { base: node.pos, dir: f.dir, length: f.length, count: f.count, seed: f.seed }, pose, f.row, stemSway(node.pos));
}

/** Write look rows for every organ visible at time t. */
export function writeLooks(st: PlantState, t: number, setRow: (row: number, floats: Float32Array) => void): void {
  const buf = new Float32Array(LOOK_ROW_FLOATS);
  const tc = st.genome.tendrilColor;
  for (const axis of st.axes) {
    setRow(axis.row, encodeStemLook(st.genome.stemLook, 0, buf));
    for (const n of axis.nodes) {
      const leaf = n.leaf;
      if (!leaf || t < leaf.bornAt || t >= leaf.shedAt) continue;
      const sen = leafSenescence(leaf, t);
      encodeLeafLook(leaf.look, sen, buf);
      buf[22] = 1 - clamp01((t - leaf.bornAt) / 22);
      // the tendril shares the leaf's row; its colour sits in texel 4
      buf[16] = lin(tc[0]);
      buf[17] = lin(tc[1]);
      buf[18] = lin(tc[2]);
      setRow(leaf.row, buf);
      const p = leaf.tendril?.pitcher;
      if (p) setRow(p.row, encodePitcherLook(p.look, p.shape, pitcherSenescence(p, t), buf));
    }
    for (const f of axis.flowers) {
      const pose = flowerPose(f, t);
      if (pose.visible) setRow(f.row, encodeFlowerLook(st.genome.flowerLook, pose.fade, buf));
    }
  }
}

/** Build the whole plant at time t into two builders (used by tests, the lab and exports). */
export function buildPlant(st: PlantState, t: number, solid: MeshBuilder, sheet: MeshBuilder): void {
  for (const axis of st.axes) {
    if (t < axis.bornAt) continue;
    buildAxis(solid, axis, t);
    for (const n of axis.nodes) {
      const leaf = n.leaf;
      if (leaf && t >= leaf.bornAt && t < leaf.shedAt) buildLeafUnit(solid, sheet, leaf, t);
    }
    for (const f of axis.flowers) buildFlower(solid, sheet, axis, f, t);
  }
}
