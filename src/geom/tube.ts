// Tubes swept along polylines: stems, tendrils, flower stalks.
import { type Vec3, add, catmull, cross, dot, norm, perp, scale, sub } from '../core/vec';
import { MeshBuilder } from './mesh';

export interface TubeOpts {
  part: number;
  sides: number;
  /** v texture coordinate per metre of length */
  vPerMetre?: number;
  /** value written to local.x per point (e.g. birth day of that stretch of stem) */
  localX?: (k: number) => number;
  /** value written to local.y per point */
  localY?: (k: number) => number;
  /** sway weight per point */
  sway: (k: number) => number;
  organRow: number;
  /** a direction to line the first ring up with, so the cross-section does not turn as the tube's course changes */
  ref?: Vec3;
  /** close the far end with a rounded point */
  cap?: boolean;
  /** length of that point as a fraction of its usual length (default 1) */
  capLength?: number;
  /** when set, the tube is rigid: every vertex samples the wind at this pivot */
  rigidPivot?: Vec3;
  rigid?: number;
}

/** Sweep a tube through pts with the given radii, using parallel-transport frames. */
export function buildTube(b: MeshBuilder, pts: readonly Vec3[], radii: readonly number[], o: TubeOpts): void {
  const n = pts.length;
  if (n < 2) return;
  const tang: Vec3[] = [];
  for (let k = 0; k < n; k++) {
    const a = pts[Math.max(0, k - 1)]!, c = pts[Math.min(n - 1, k + 1)]!;
    tang.push(norm(sub(c, a)));
  }
  const us: Vec3[] = [];
  let u = perp(tang[0]!);
  if (o.ref) {
    const d0 = dot(o.ref, tang[0]!);
    const c: Vec3 = [o.ref[0] - tang[0]![0] * d0, o.ref[1] - tang[0]![1] * d0, o.ref[2] - tang[0]![2] * d0];
    if (Math.hypot(c[0], c[1], c[2]) > 0.05) u = norm(c);
  }
  for (let k = 0; k < n; k++) {
    const t = tang[k]!;
    const d = dot(u, t);
    u = norm([u[0] - t[0] * d, u[1] - t[1] * d, u[2] - t[2] * d]);
    us.push(u);
  }
  const lens: number[] = [0];
  for (let k = 1; k < n; k++) {
    const a = pts[k - 1]!, c = pts[k]!;
    lens.push(lens[k - 1]! + Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]));
  }
  const extra = o.cap ? 2 : 0;
  const rows = n - 1 + extra;
  const sides = o.sides;
  const start = b.nv;
  const vpm = o.vPerMetre ?? 10;
  b.grid(
    sides,
    rows,
    (i, j) => {
      let k = j, r: number, c: Vec3;
      if (j >= n) {
        // rounded cap: two extra rings shrinking to a point just past the end
        k = n - 1;
        const f = (j - (n - 1)) / extra;
        r = radii[k]! * Math.sqrt(Math.max(0, 1 - f * f)) + 1e-6;
        c = add(pts[k]!, scale(tang[k]!, radii[k]! * 1.6 * f * (o.capLength ?? 1)));
      } else {
        r = radii[k]!;
        c = pts[k]!;
      }
      const ang = (i / sides) * Math.PI * 2;
      const U = us[k]!, V = cross(tang[k]!, U);
      const cs = Math.cos(ang) * r, sn = Math.sin(ang) * r;
      return [c[0] + U[0] * cs + V[0] * sn, c[1] + U[1] * cs + V[1] * sn, c[2] + U[2] * cs + V[2] * sn];
    },
    {
      part: o.part,
      wrapU: true,
      uv: (i, j) => [i / sides, lens[Math.min(j, n - 1)]! * vpm],
      local: (_i, j) => [o.localX ? o.localX(Math.min(j, n - 1)) : 0, o.localY ? o.localY(Math.min(j, n - 1)) : 0, 0],
    },
  );
  b.setOrgan(start, b.nv, o.organRow);
  const w = sides + 1;
  for (let j = 0; j <= rows; j++) {
    const k = Math.min(j, n - 1);
    const wt = o.sway(k);
    for (let i = 0; i <= sides; i++) {
      const v = start + j * w + i;
      if (o.rigidPivot) {
        b.meta[v * 4 + 2] = wt;
        b.meta[v * 4 + 3] = o.rigid ?? 0;
        b.swayPos[v * 3] = o.rigidPivot[0];
        b.swayPos[v * 3 + 1] = o.rigidPivot[1];
        b.swayPos[v * 3 + 2] = o.rigidPivot[2];
      } else {
        // sample the wind at the centreline so the whole ring moves together
        b.meta[v * 4 + 2] = wt;
        b.meta[v * 4 + 3] = 0;
        const c = pts[k]!;
        b.swayPos[v * 3] = c[0];
        b.swayPos[v * 3 + 1] = c[1];
        b.swayPos[v * 3 + 2] = c[2];
      }
    }
  }
}

/** Resample a control polyline with a Catmull-Rom spline, `sub` points per span. Passes through every control point. */
export function smoothPath(ctrl: readonly Vec3[], subdiv: number): Vec3[] {
  const n = ctrl.length;
  if (n < 3) return ctrl.map((p) => [p[0], p[1], p[2]] as Vec3);
  const out: Vec3[] = [];
  for (let k = 0; k < n - 1; k++) {
    const p0 = ctrl[Math.max(0, k - 1)]!, p1 = ctrl[k]!, p2 = ctrl[k + 1]!, p3 = ctrl[Math.min(n - 1, k + 2)]!;
    for (let s = 0; s < subdiv; s++) out.push(catmull(p0, p1, p2, p3, s / subdiv));
  }
  out.push([ctrl[n - 1]![0], ctrl[n - 1]![1], ctrl[n - 1]![2]]);
  return out;
}

/** Length of a polyline. */
export function pathLength(pts: readonly Vec3[]): number {
  let l = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1]!, c = pts[k]!;
    l += Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  }
  return l;
}
