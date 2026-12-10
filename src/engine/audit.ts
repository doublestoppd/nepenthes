// Counts where the plant's parts pass through each other or through the fixed solids.
// A measuring tool for the growth rules (and their tests); nothing in the game depends on it.
import { type Vec3, addScaled, cross, dot, framePoint, sub } from '../core/vec';
import { leafHalfWidth, leafMidrib } from '../geom/leaf';
import { PitcherForm } from '../geom/pitcher';
import { segSegDist } from './collide';
import type { LeafOrgan, PitcherOrgan, PlantState } from './types';
import { solidPenetration, supportStems } from './world';

const FULL = { grow: 1, wither: 0 };
const BARS = supportStems();

export interface Audit {
  leaves: number;
  pitchers: number;
  pitcherPitcher: number;
  pitcherStem: number;
  pitcherBar: number;
  pitcherSolid: number;
  leafPitcher: number;
  leafLeaf: number;
  leafStem: number;
  leafBar: number;
  leafSolid: number;
  tendrilPitcher: number;
  tendrilLeaf: number;
  tendrilStem: number;
  tendrilBar: number;
  tendrilSolid: number;
}

type Seg = [Vec3, Vec3];
type Tri = [Vec3, Vec3, Vec3];
interface Box { lo: Vec3; hi: Vec3 }

function boxOf(pts: Vec3[], pad: number): Box {
  const lo: Vec3 = [1e9, 1e9, 1e9], hi: Vec3 = [-1e9, -1e9, -1e9];
  for (const p of pts) for (let i = 0; i < 3; i++) {
    if (p[i]! - pad < lo[i]!) lo[i] = p[i]! - pad;
    if (p[i]! + pad > hi[i]!) hi[i] = p[i]! + pad;
  }
  return { lo, hi };
}
const boxesMeet = (a: Box, b: Box): boolean => a.lo[0] <= b.hi[0] && b.lo[0] <= a.hi[0] && a.lo[1] <= b.hi[1] && b.lo[1] <= a.hi[1] && a.lo[2] <= b.hi[2] && b.lo[2] <= a.hi[2];

/** Does segment pq pass through triangle abc? */
export function segTri(p: Vec3, q: Vec3, a: Vec3, b: Vec3, c: Vec3): boolean {
  const e1 = sub(b, a), e2 = sub(c, a), d = sub(q, p);
  const h = cross(d, e2);
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-14) return false;
  const f = 1 / det, s = sub(p, a);
  const u = f * dot(s, h);
  if (u < 0 || u > 1) return false;
  const qv = cross(s, e1);
  const v = f * dot(d, qv);
  if (v < 0 || u + v > 1) return false;
  const t = f * dot(e2, qv);
  return t > 0 && t < 1;
}

interface LeafGeo { leaf: LeafOrgan; axis: number; node: number; grid: Vec3[][]; edges: Seg[]; tris: Tri[]; box: Box; tendril: Vec3[]; tBox: Box | null }
interface PitGeo { p: PitcherOrgan; leaf: LeafOrgan; sph: { c: Vec3; r: number }[]; box: Box }

const ACROSS = [-0.92, -0.46, 0, 0.46, 0.92];
const ALONG = 12;

export function auditPlant(st: PlantState, t = st.time): Audit {
  const leaves: LeafGeo[] = [], pits: PitGeo[] = [];
  const stems: { a: Vec3; b: Vec3; r: number; axis: number; k: number }[] = [];
  for (const axis of st.axes) {
    for (let k = 1; k < axis.nodes.length; k++) {
      const n = axis.nodes[k]!;
      if (n.bornAt <= t) stems.push({ a: axis.nodes[k - 1]!.pos, b: n.pos, r: n.radius, axis: axis.id, k });
    }
    axis.nodes.forEach((n, k) => {
      const leaf = n.leaf;
      if (!leaf || leaf.bornAt + leaf.growDays > t || t >= leaf.dieAt) return;
      const m = leafMidrib(leaf.shape, { anchor: leaf.anchor, dir: leaf.dir, side: leaf.side, stemDir: leaf.stemDir }, FULL, ALONG);
      const grid: Vec3[][] = [];
      for (let j = 0; j <= ALONG; j++) {
        const hw = leafHalfWidth(leaf.shape, j / ALONG, FULL);
        grid.push(ACROSS.map((x) => addScaled(m.p[j]!, m.s[j]!, hw * x)));
      }
      const edges: Seg[] = [], tris: Tri[] = [];
      // the first stretch clasps the stem and is left out
      for (let j = 2; j < ALONG; j++) {
        for (let i = 0; i < ACROSS.length; i++) {
          edges.push([grid[j]![i]!, grid[j + 1]![i]!]);
          if (i + 1 < ACROSS.length) {
            edges.push([grid[j]![i]!, grid[j]![i + 1]!]);
            tris.push([grid[j]![i]!, grid[j + 1]![i]!, grid[j]![i + 1]!], [grid[j]![i + 1]!, grid[j + 1]![i]!, grid[j + 1]![i + 1]!]);
          }
        }
      }
      const td = leaf.tendril;
      const tendril: Vec3[] = [];
      if (td) {
        for (let i = 0; i + 1 < td.pts.length; i++) {
          const a = td.pts[i]!, b = td.pts[i + 1]!;
          const n2 = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.004));
          for (let s = 0; s < n2; s++) tendril.push([a[0] + ((b[0] - a[0]) * s) / n2, a[1] + ((b[1] - a[1]) * s) / n2, a[2] + ((b[2] - a[2]) * s) / n2]);
        }
        tendril.push(td.pts[td.pts.length - 1]!);
      }
      leaves.push({ leaf, axis: axis.id, node: k, grid, edges, tris, box: boxOf(grid.flat(), 0.002), tendril, tBox: tendril.length ? boxOf(tendril, 0.004) : null });
      const p = td?.pitcher;
      if (p && t >= p.openAt && t < p.dieAt) {
        const F = new PitcherForm(p.shape, { grow: 1, lidOpen: 1, wither: 0 });
        const sph: { c: Vec3; r: number }[] = [];
        for (let v = 0.06; v <= 1.001; v += 0.085) sph.push({ c: framePoint(p.frame, F.axis(v)), r: F.radius(Math.min(1, v)) });
        pits.push({ p, leaf, sph, box: boxOf(sph.map((s) => s.c), Math.max(...sph.map((s) => s.r))) });
      }
    });
  }
  const A: Audit = { leaves: leaves.length, pitchers: pits.length, pitcherPitcher: 0, pitcherStem: 0, pitcherBar: 0, pitcherSolid: 0, leafPitcher: 0, leafLeaf: 0, leafStem: 0, leafBar: 0, leafSolid: 0, tendrilPitcher: 0, tendrilLeaf: 0, tendrilStem: 0, tendrilBar: 0, tendrilSolid: 0 };
  const TOL = 0.0015;
  const inSph = (q: Vec3, P: PitGeo, tol: number): boolean => P.sph.some((s) => Math.hypot(q[0] - s.c[0], q[1] - s.c[1], q[2] - s.c[2]) < s.r - tol);

  for (let i = 0; i < pits.length; i++) {
    const P = pits[i]!;
    for (let j = i + 1; j < pits.length; j++) {
      const Q = pits[j]!;
      if (!boxesMeet(P.box, Q.box)) continue;
      if (P.sph.some((a) => Q.sph.some((b) => Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1], a.c[2] - b.c[2]) < a.r + b.r - TOL))) A.pitcherPitcher++;
    }
    if (P.sph.some((s) => stems.some((c) => segSegDist(s.c, s.c, c.a, c.b) < s.r + c.r - TOL))) A.pitcherStem++;
    if (P.sph.some((s) => BARS.some((c) => segSegDist(s.c, s.c, c.a, c.b) < s.r + c.r - TOL))) A.pitcherBar++;
    if (P.sph.some((s) => solidPenetration(s.c, s.r) > 0.004)) A.pitcherSolid++;
  }
  for (let i = 0; i < leaves.length; i++) {
    const L = leaves[i]!;
    const pts = L.grid.slice(2).flat();
    if (pits.some((P) => boxesMeet(L.box, P.box) && pts.some((q) => inSph(q, P, 0.002)))) A.leafPitcher++;
    if (L.edges.some(([a, b]) => stems.some((c) => !(c.axis === L.axis && Math.abs(c.k - L.node) <= 2) && segSegDist(a, b, c.a, c.b) < c.r * 0.6))) A.leafStem++;
    if (L.edges.some(([a, b]) => BARS.some((c) => segSegDist(a, b, c.a, c.b) < c.r * 0.6))) A.leafBar++;
    if (pts.some((q) => solidPenetration(q, 0) > 0.003)) A.leafSolid++;
    for (let j = i + 1; j < leaves.length; j++) {
      const M = leaves[j]!;
      if (!boxesMeet(L.box, M.box)) continue;
      const hit = (X: LeafGeo, Y: LeafGeo): boolean => X.edges.some(([a, b]) => Y.tris.some((tr) => segTri(a, b, tr[0], tr[1], tr[2])));
      if (hit(L, M) || hit(M, L)) A.leafLeaf++;
    }
    const T = L.tendril;
    if (T.length > 1 && L.tBox) {
      const r = L.leaf.tendril!.r1;
      const own = L.leaf.tendril!.pitcher;
      if (pits.some((P) => P.p !== own && boxesMeet(L.tBox!, P.box) && T.some((q) => inSph(q, P, 0.001)))) A.tendrilPitcher++;
      let leafHit = false;
      for (const M of leaves) {
        if (M === L || !boxesMeet(L.tBox, M.box)) continue;
        for (let s = 0; s + 1 < T.length && !leafHit; s++) if (M.tris.some((tr) => segTri(T[s]!, T[s + 1]!, tr[0], tr[1], tr[2]))) leafHit = true;
        if (leafHit) break;
      }
      if (leafHit) A.tendrilLeaf++;
      const body = T.slice(2);
      if (body.some((q) => stems.some((c) => segSegDist(q, q, c.a, c.b) < c.r - 0.0003))) A.tendrilStem++;
      if (body.some((q) => BARS.some((c) => segSegDist(q, q, c.a, c.b) < c.r - 0.0003))) A.tendrilBar++;
      if (body.some((q) => solidPenetration(q, r) > 0.003)) A.tendrilSolid++;
    }
  }
  return A;
}
