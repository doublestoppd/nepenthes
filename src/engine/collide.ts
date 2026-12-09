// Distance queries between capsules. Brute force: a plant has a few hundred at most.
import { type Vec3, clamp } from '../core/vec';
import type { Capsule } from './world';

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

export class Colliders {
  caps: Capsule[] = [];
  add(a: Vec3, b: Vec3, r: number, tag: number): void {
    this.caps.push({ a, b, r, tag });
  }
  /** Deepest overlap of a capsule with everything except the given tags. 0 when clear. */
  penetration(a: Vec3, b: Vec3, r: number, ignore: (tag: number) => boolean, margin = 0): number {
    let pen = 0;
    for (const c of this.caps) {
      if (ignore(c.tag)) continue;
      // cheap reject on bounding distance
      const d = segSegDist(a, b, c.a, c.b) - r - c.r - margin;
      if (d < 0 && -d > pen) pen = -d;
    }
    return pen;
  }
  /** Sum of overlaps, for soft scoring. */
  crowding(a: Vec3, b: Vec3, r: number, ignore: (tag: number) => boolean, margin: number): number {
    let sum = 0;
    for (const c of this.caps) {
      if (ignore(c.tag)) continue;
      const d = segSegDist(a, b, c.a, c.b) - r - c.r - margin;
      if (d < 0) sum += -d;
    }
    return sum;
  }
}
