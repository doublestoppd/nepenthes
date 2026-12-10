// Distance queries between capsules, with a uniform grid so a query only looks at what is near it.
import { type Vec3, clamp } from '../core/vec';
import { type Capsule, CapKind } from './world';

/** Shortest distance between segments p1-q1 and p2-q2. */
export function segSegDist(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): number {
  const d1x = q1[0] - p1[0], d1y = q1[1] - p1[1], d1z = q1[2] - p1[2];
  const d2x = q2[0] - p2[0], d2y = q2[1] - p2[1], d2z = q2[2] - p2[2];
  const rx = p1[0] - p2[0], ry = p1[1] - p2[1], rz = p1[2] - p2[2];
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s: number, t: number;
  if (a <= 1e-14 && e <= 1e-14) return Math.hypot(rx, ry, rz);
  if (a <= 1e-14) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-14) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const den = a * e - b * b;
      s = den > 1e-14 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }
  const cx = rx + d1x * s - d2x * t, cy = ry + d1y * s - d2y * t, cz = rz + d1z * s - d2z * t;
  return Math.hypot(cx, cy, cz);
}

export function pointSegDist(p: Vec3, a: Vec3, b: Vec3): number {
  return segSegDist(p, p, a, b);
}

/** Closest point on segment ab to p. */
export function closestOnSeg(p: Vec3, a: Vec3, b: Vec3): Vec3 {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 > 1e-14 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / l2, 0, 1) : 0;
  return [a[0] + dx * t, a[1] + dy * t, a[2] + dz * t];
}

interface Boxed extends Capsule {
  lo: Vec3;
  hi: Vec3;
}
export type Ignore = (tag: number, kind: CapKind) => boolean;

/** Edge of a grid cell, metres. Leaf and pitcher capsules are a few centimetres across. */
const CELL = 0.09;
/** A capsule whose box covers more cells than this (a long trellis bar) is kept in a short list checked every time. */
const WIDE = 48;
const cellKey = (x: number, y: number, z: number): number => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);

/**
 * Capsules in a uniform grid. Queries visit exactly the capsules a plain scan would, in the order they were added,
 * so results do not depend on the grid at all: it only skips capsules whose boxes cannot touch the query.
 */
export class Colliders {
  caps: Boxed[] = [];
  private grid = new Map<number, number[]>();
  private wide: number[] = [];
  private stamp = new Int32Array(256);
  private tick = 0;
  private found = new Int32Array(256);
  add(a: Vec3, b: Vec3, r: number, tag: number, kind: CapKind = CapKind.stem): void {
    const lo: Vec3 = [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r];
    const hi: Vec3 = [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r];
    const i = this.caps.length;
    this.caps.push({ a, b, r, tag, kind, lo, hi });
    const x0 = Math.floor(lo[0] / CELL), y0 = Math.floor(lo[1] / CELL), z0 = Math.floor(lo[2] / CELL);
    const x1 = Math.floor(hi[0] / CELL), y1 = Math.floor(hi[1] / CELL), z1 = Math.floor(hi[2] / CELL);
    if (!((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) <= WIDE) || x0 < -500 || y0 < -500 || z0 < -500 || x1 > 500 || y1 > 500 || z1 > 500) {
      this.wide.push(i);
      return;
    }
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const k = cellKey(x, y, z);
      const cell = this.grid.get(k);
      if (cell) cell.push(i);
      else this.grid.set(k, [i]);
    }
  }
  private test(c: Boxed, a: Vec3, b: Vec3, reach: number, lx: number, ly: number, lz: number, hx: number, hy: number, hz: number, ignore: Ignore, visit: (c: Boxed, gap: number) => void): void {
    if (c.lo[0] > hx || c.hi[0] < lx || c.lo[1] > hy || c.hi[1] < ly || c.lo[2] > hz || c.hi[2] < lz) return;
    if (ignore(c.tag, c.kind ?? CapKind.stem)) return;
    const d = segSegDist(a, b, c.a, c.b) - c.r;
    if (d < reach) visit(c, d);
  }
  /** Visit every capsule nearer than `reach` to segment ab (surface to axis), with that distance. */
  private near(a: Vec3, b: Vec3, reach: number, ignore: Ignore, visit: (c: Boxed, gap: number) => void): void {
    const lx = Math.min(a[0], b[0]) - reach, ly = Math.min(a[1], b[1]) - reach, lz = Math.min(a[2], b[2]) - reach;
    const hx = Math.max(a[0], b[0]) + reach, hy = Math.max(a[1], b[1]) + reach, hz = Math.max(a[2], b[2]) + reach;
    const caps = this.caps;
    const x0 = Math.floor(lx / CELL), y0 = Math.floor(ly / CELL), z0 = Math.floor(lz / CELL);
    const x1 = Math.floor(hx / CELL), y1 = Math.floor(hy / CELL), z1 = Math.floor(hz / CELL);
    const cells = (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1);
    // a very large query, or one outside the grid's range, is cheaper and safer as a plain scan
    if (!(cells <= 400) || cells * 2 > caps.length || x0 < -500 || y0 < -500 || z0 < -500 || x1 > 500 || y1 > 500 || z1 > 500) {
      for (const c of caps) this.test(c, a, b, reach, lx, ly, lz, hx, hy, hz, ignore, visit);
      return;
    }
    if (this.stamp.length < caps.length) {
      this.stamp = new Int32Array(caps.length * 2);
      this.found = new Int32Array(caps.length * 2);
      this.tick = 0;
    }
    const tick = ++this.tick, stamp = this.stamp, found = this.found;
    let n = 0;
    for (const i of this.wide) found[n++] = i;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const cell = this.grid.get(cellKey(x, y, z));
      if (!cell) continue;
      for (const i of cell) if (stamp[i] !== tick) { stamp[i] = tick; found[n++] = i; }
    }
    // in the order they were added, exactly as a plain scan would meet them
    const list = found.subarray(0, n).sort();
    for (let k = 0; k < n; k++) this.test(caps[list[k]!]!, a, b, reach, lx, ly, lz, hx, hy, hz, ignore, visit);
  }
  /** Deepest overlap of a capsule with everything not ignored. 0 when clear. */
  penetration(a: Vec3, b: Vec3, r: number, ignore: Ignore, margin = 0): number {
    let pen = 0;
    this.near(a, b, r + margin, ignore, (_c, d) => {
      const o = r + margin - d;
      if (o > pen) pen = o;
    });
    return pen;
  }
  /** Free space between a capsule and the nearest thing not ignored, up to `max`. */
  clearance(a: Vec3, b: Vec3, r: number, ignore: Ignore, max: number): number {
    let gap = max;
    this.near(a, b, r + max, ignore, (_c, d) => {
      if (d - r < gap) gap = d - r;
    });
    return Math.max(0, gap);
  }
  /** Sum of overlaps, for soft scoring. */
  crowding(a: Vec3, b: Vec3, r: number, ignore: Ignore, margin: number): number {
    let sum = 0;
    this.near(a, b, r + margin, ignore, (_c, d) => {
      sum += r + margin - d;
    });
    return sum;
  }
  /**
   * The push that would move a sphere (centre q, radius r) clear of what it overlaps, or null when it is clear.
   */
  pushOut(q: Vec3, r: number, ignore: Ignore, margin: number): Vec3 | null {
    let out: Vec3 | null = null;
    this.near(q, q, r + margin, ignore, (c, d) => {
      const o = r + margin - d;
      const n = closestOnSeg(q, c.a, c.b);
      let dx = q[0] - n[0], dy = q[1] - n[1], dz = q[2] - n[2];
      const l = Math.hypot(dx, dy, dz);
      if (l < 1e-7) { dx = 0; dy = 1; dz = 0; } else { dx /= l; dy /= l; dz /= l; }
      out = out ?? [0, 0, 0];
      out[0] += dx * o; out[1] += dy * o; out[2] += dz * o;
    });
    return out;
  }
}
