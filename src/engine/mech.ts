// Stem mechanics. Each stem is an elastic rod, clamped where it is rooted (or where it leaves its parent stem), that
// carries its own weight and the weight of its leaves and pitchers. It bends under that load, rests on the ground and
// against the shrub where it touches them, and is held where a tendril has taken a grip.
//
// The rod is a chain of straight segments joined at the nodes. Joint j turns by an angle proportional to the bending
// moment there: turn = moment * length / (E * I). Stiffness grows as the stem ages and lignifies, and the law is
// incremental (turn changes by the CHANGE in moment over the stiffness of the day), so a stem that stiffens does not
// spring back up: wood laid down under load is at ease in the shape it had.
//
// Numbers are in SI units (metres, newtons). The material values are plausible for a green climbing stem; they are
// not measurements of Nepenthes.
import { type Vec3, cross, dot } from '../core/vec';
import { closestOnSeg } from './collide';
import type { Axis, StemNode } from './types';
import { type Capsule, WORLD, terrainY } from './world';

export type Quat = [number, number, number, number];
export const QID: Quat = [0, 0, 0, 1];

export function qMul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export function qInv(q: Quat): Quat {
  return [-q[0], -q[1], -q[2], q[3]];
}
export function qRot(q: Quat, v: Vec3): Vec3 {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
/** Rotation by |v| radians about v. */
export function qFromVec(v: Vec3): Quat {
  const a = Math.hypot(v[0], v[1], v[2]);
  if (a < 1e-9) return [v[0] / 2, v[1] / 2, v[2] / 2, 1];
  const s = Math.sin(a / 2) / a;
  return [v[0] * s, v[1] * s, v[2] * s, Math.cos(a / 2)];
}
export function qNorm(q: Quat): Quat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

export const GRAVITY = 9.81;
/** Young's modulus of a stem of a given age in days, Pa: soft green tissue that lignifies over a couple of months. */
export function stemModulus(ageDays: number): number {
  const t = Math.min(1, Math.max(0, ageDays) / 60);
  return 0.35e9 + (3.2e9 - 0.35e9) * t * t * (3 - 2 * t);
}
const MAX_TURN = 1.1;
/** the most a coiled tendril can hold, newtons */
const GRIP_MAX = 3;

export interface RootPose {
  p: Vec3;
  q: Quat;
}

export interface SolveInput {
  axis: Axis;
  root: RootPose;
  /** plant age, days */
  time: number;
  /** downward load carried at each node, newtons (index = node) */
  weight: number[];
  /** other forces applied at nodes (the pull of side branches), newtons */
  extra: (Vec3 | null)[];
  bars: Capsule[];
}

/**
 * Bring one stem to rest under its loads. Updates pos, q, bend, tq and the contact forces of every node in place.
 * Returns the net force the stem passes on to whatever holds its root, and how far any node moved.
 */
export function solveAxis(inp: SolveInput): { rootForce: Vec3; moved: number } {
  const nodes = inp.axis.nodes, n = nodes.length - 1;
  const first = nodes[0]!;
  const before = nodes.map((nd) => nd.pos);
  if (n < 1) {
    first.pos = [inp.root.p[0], inp.root.p[1], inp.root.p[2]];
    first.q = inp.root.q;
    return { rootForce: [0, -(inp.weight[0] ?? 0), 0], moved: Math.hypot(first.pos[0] - before[0]![0], first.pos[1] - before[0]![1], first.pos[2] - before[0]![2]) };
  }
  // per joint j = 1..n (the joint at node j-1 that carries segment j)
  const K = new Float64Array(n + 1), invK = new Float64Array(n + 1);
  const phi: Vec3[] = [[0, 0, 0]], phi0: Vec3[] = [[0, 0, 0]], tq0: Vec3[] = [[0, 0, 0]];
  for (let j = 1; j <= n; j++) {
    const nd = nodes[j]!;
    const L = Math.hypot(nd.rv![0], nd.rv![1], nd.rv![2]) || 1e-4;
    const r = Math.max(nd.radius, nodes[j - 1]!.radius);
    K[j] = (stemModulus(inp.time - nodes[j - 1]!.bornAt) * Math.PI * r * r * r * r) / 4 / L;
    invK[j] = 1 / K[j]!;
    phi.push([...(nd.bend ?? [0, 0, 0])] as Vec3);
    phi0.push([...(nd.bend ?? [0, 0, 0])] as Vec3);
    tq0.push([...(nd.tq ?? [0, 0, 0])] as Vec3);
  }
  const p: Vec3[] = new Array(n + 1), q: Quat[] = new Array(n + 1);
  const fk = (): void => {
    p[0] = inp.root.p;
    q[0] = inp.root.q;
    for (let j = 1; j <= n; j++) {
      q[j] = qNorm(qMul(qFromVec(phi[j]!), q[j - 1]!));
      const s = qRot(q[j]!, nodes[j]!.rv!);
      p[j] = [p[j - 1]![0] + s[0], p[j - 1]![1] + s[1], p[j - 1]![2] + s[2]];
    }
  };
  // contact forces, kept from one solve to the next so a resting stem stays at rest
  const lg = new Float64Array(n + 1), lb = new Float64Array(n + 1);
  const lp: Vec3[] = [], bn: Vec3[] = [];
  for (let m = 0; m <= n; m++) {
    lg[m] = nodes[m]!.lg ?? 0;
    lb[m] = nodes[m]!.lb ?? 0;
    lp.push(nodes[m]!.pin ? ([...(nodes[m]!.lp ?? [0, 0, 0])] as Vec3) : [0, 0, 0]);
    bn.push([0, 0, 0]);
  }
  // each stem of the shrub as a ball that contains it, to skip those nowhere near
  const ball = inp.bars.map((b) => ({ c: [(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2, (b.a[2] + b.b[2]) / 2] as Vec3, r: Math.hypot(b.a[0] - b.b[0], b.a[1] - b.b[1], b.a[2] - b.b[2]) / 2 + b.r + 0.03 }));
  const F: Vec3[] = new Array(n + 1);
  const tau: Vec3[] = new Array(n + 1);
  /** how far node m moves, squared and weighted by compliance, per unit of force along d: the inverse of a contact's stiffness */
  const give = (m: number, d: Vec3 | null): number => {
    let g = 0;
    for (let j = 1; j <= m; j++) {
      const lx = p[m]![0] - p[j - 1]![0], ly = p[m]![1] - p[j - 1]![1], lz = p[m]![2] - p[j - 1]![2];
      if (d) {
        const c = cross([lx, ly, lz], d);
        g += (c[0] * c[0] + c[1] * c[1] + c[2] * c[2]) * invK[j]!;
      } else g += (lx * lx + ly * ly + lz * lz) * invK[j]!;
    }
    return g;
  };
  let beta = 0.22, lastRes = Infinity;
  const UP: Vec3 = [0, 1, 0];
  for (let it = 0; it < 70; it++) {
    fk();
    for (let m = 1; m <= n; m++) {
      const nd = nodes[m]!, pm = p[m]!;
      // the ground
      const pen = terrainY(pm[0], pm[2]) + WORLD.soilMound + nd.radius - pm[1];
      if (pen > -0.02 || lg[m]! > 0) {
        const g = give(m, UP);
        lg[m] = Math.max(0, lg[m]! + (0.6 * Math.max(pen, -0.02)) / Math.max(g, 1e-9));
      }
      // the shrub: the nearest of its stems
      let bestPen = -1e9, bq: Vec3 | null = null;
      for (let bi = 0; bi < inp.bars.length; bi++) {
        const b = inp.bars[bi]!, bl = ball[bi]!;
        const ex = pm[0] - bl.c[0], ey = pm[1] - bl.c[1], ez = pm[2] - bl.c[2];
        if (ex * ex + ey * ey + ez * ez > bl.r * bl.r) continue;
        const c = closestOnSeg(pm, b.a, b.b);
        const d = Math.hypot(pm[0] - c[0], pm[1] - c[1], pm[2] - c[2]);
        const pe = b.r + nd.radius - d;
        if (pe > bestPen && d > 1e-6) {
          bestPen = pe;
          bq = [(pm[0] - c[0]) / d, (pm[1] - c[1]) / d, (pm[2] - c[2]) / d];
        }
      }
      if (bq && (bestPen > -0.01 || lb[m]! > 0)) {
        const g = give(m, bq);
        lb[m] = Math.max(0, lb[m]! + (0.6 * Math.max(bestPen, -0.01)) / Math.max(g, 1e-9));
        bn[m] = bq;
      } else lb[m] = 0;
      // a tendril's grip
      if (nd.pin) {
        const g = Math.max(give(m, null), 1e-9);
        const l = lp[m]!;
        l[0] += (0.5 * (nd.pin[0] - pm[0])) / g;
        l[1] += (0.5 * (nd.pin[1] - pm[1])) / g;
        l[2] += (0.5 * (nd.pin[2] - pm[2])) / g;
        // a tendril holds only so much (a few hundred grams); past that the stem pulls through its grip
        const h = Math.hypot(l[0], l[1], l[2]);
        if (h > GRIP_MAX) {
          l[0] *= GRIP_MAX / h;
          l[1] *= GRIP_MAX / h;
          l[2] *= GRIP_MAX / h;
        }
      }
      const e = inp.extra[m];
      F[m] = [lb[m]! * bn[m]![0] + lp[m]![0] + (e ? e[0] : 0), -inp.weight[m]! + lg[m]! + lb[m]! * bn[m]![1] + lp[m]![1] + (e ? e[1] : 0), lb[m]! * bn[m]![2] + lp[m]![2] + (e ? e[2] : 0)];
    }
    // bending moment at each joint from everything beyond it
    let fs: Vec3 = [0, 0, 0], t: Vec3 = [0, 0, 0];
    for (let j = n; j >= 1; j--) {
      fs = [fs[0] + F[j]![0], fs[1] + F[j]![1], fs[2] + F[j]![2]];
      const c = cross([p[j]![0] - p[j - 1]![0], p[j]![1] - p[j - 1]![1], p[j]![2] - p[j - 1]![2]], fs);
      t = [t[0] + c[0], t[1] + c[1], t[2] + c[2]];
      tau[j] = t;
    }
    let res = 0;
    const next: Vec3[] = [[0, 0, 0]];
    for (let j = 1; j <= n; j++) {
      const want: Vec3 = [phi0[j]![0] + (tau[j]![0] - tq0[j]![0]) * invK[j]!, phi0[j]![1] + (tau[j]![1] - tq0[j]![1]) * invK[j]!, phi0[j]![2] + (tau[j]![2] - tq0[j]![2]) * invK[j]!];
      const a = Math.hypot(want[0], want[1], want[2]);
      if (a > MAX_TURN) {
        want[0] *= MAX_TURN / a;
        want[1] *= MAX_TURN / a;
        want[2] *= MAX_TURN / a;
      }
      const d: Vec3 = [want[0] - phi[j]![0], want[1] - phi[j]![1], want[2] - phi[j]![2]];
      res += dot(d, d);
      next.push(d);
    }
    // if it is getting worse, not better, take smaller steps
    if (res > lastRes * 1.02) beta = Math.max(0.03, beta * 0.6);
    lastRes = res;
    for (let j = 1; j <= n; j++) {
      phi[j]![0] += beta * next[j]![0];
      phi[j]![1] += beta * next[j]![1];
      phi[j]![2] += beta * next[j]![2];
    }
    if (res < 1e-10 && it > 6) break;
  }
  fk();
  let moved = 0;
  const total: Vec3 = [0, -(inp.weight[0] ?? 0), 0];
  for (let m = 0; m <= n; m++) {
    const nd: StemNode = nodes[m]!;
    moved = Math.max(moved, Math.hypot(p[m]![0] - before[m]![0], p[m]![1] - before[m]![1], p[m]![2] - before[m]![2]));
    nd.pos = [p[m]![0], p[m]![1], p[m]![2]];
    nd.q = q[m]!;
    if (m >= 1) {
      nd.bend = phi[m]!;
      nd.tq = tau[m]!;
      nd.lg = lg[m]!;
      nd.lb = lb[m]!;
      if (nd.pin) nd.lp = lp[m]!;
      // (what a branch passes to its parent is its weight; what its own contacts carry is left out, so that two stems
      // each held by tendrils never pull against one another through the joint)
      total[1] -= inp.weight[m]!;
    }
  }
  return { rootForce: total, moved };
}
