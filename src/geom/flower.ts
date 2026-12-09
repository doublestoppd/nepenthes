// Flower spike: a tall raceme of many small four-tepalled flowers.
import { Rng } from '../core/rng';
import { type Vec3, add, addScaled, clamp01, cross, mix, norm, perp, rotateAxis, scale, smoothstep } from '../core/vec';
import { MeshBuilder, Part } from './mesh';
import { buildTube } from './tube';

export interface FlowerSpec {
  base: Vec3;
  dir: Vec3;
  length: number;
  count: number;
  seed: number;
}
export interface FlowerPoseT {
  grow: number;
  bloom: number;
  fade: number;
}

export function buildFlowerSpike(solid: MeshBuilder, sheet: MeshBuilder, f: FlowerSpec, pose: FlowerPoseT, row: number, swayBase: number): void {
  const g = clamp01(pose.grow);
  const L = f.length * mix(0.03, 1, g * g * (3 - 2 * g));
  const rng = new Rng(f.seed);
  const side = perp(f.dir);
  const lean = rng.range(0.1, 0.3) * (1 + 1.5 * pose.fade);
  // spine: gently curved, nodding slightly at the tip
  const n = 16;
  const pts: Vec3[] = [], radii: number[] = [], dirs: Vec3[] = [];
  let p = f.base, d = f.dir;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    if (k > 0) {
      d = norm(rotateAxis(d, side, (lean / n) * (0.4 + 1.6 * t)));
      p = addScaled(p, d, L / n);
    }
    pts.push(p);
    dirs.push(d);
    radii.push(mix(0.0024, 0.0008, t) * mix(0.4, 1, g));
  }
  const swayAt = (t: number): number => swayBase + 2.2 * t * t * (L / 0.3);
  buildTube(solid, pts, radii, { part: Part.flower, sides: 6, organRow: row, sway: (k) => swayAt(k / n), cap: true, localX: () => 0 });
  // flowers on the upper 62% (the lower part is bare peduncle)
  const start = 0.38;
  const fs = mix(0.4, 1, g) * (1 - 0.35 * pose.fade);
  for (let i = 0; i < f.count; i++) {
    const u = (i + 0.5) / f.count;
    const t = start + (1 - start) * u;
    const x = t * n, k = Math.min(n - 1, Math.floor(x)), fr = x - k;
    const c: Vec3 = [pts[k]![0] + (pts[k + 1]![0] - pts[k]![0]) * fr, pts[k]![1] + (pts[k + 1]![1] - pts[k]![1]) * fr, pts[k]![2] + (pts[k + 1]![2] - pts[k]![2]) * fr];
    const ax = dirs[k]!;
    const az = i * 2.39996 + rng.range(-0.2, 0.2);
    const radial = norm(rotateAxis(perp(ax), ax, az));
    // flowers open from the bottom of the spike upward
    const open = smoothstep(u - 0.12, u + 0.12, pose.bloom * 1.25 - 0.1);
    const pedLen = mix(0.006, 0.014, 1 - u * 0.5) * fs * mix(0.5, 1, open);
    const pd = norm(add(scale(radial, 1), scale(ax, mix(0.9, 0.25, open) - 0.5 * pose.fade)));
    const tipP = addScaled(c, pd, pedLen);
    const w = swayAt(t);
    buildTube(solid, [c, addScaled(c, pd, pedLen * 0.5), tipP], [0.00045 * fs, 0.0004 * fs, 0.0004 * fs], { part: Part.flower, sides: 4, organRow: row, sway: () => w, localX: () => 0 });
    // four tepals
    const ts = mix(0.0022, 0.0042, open) * fs;
    const a1 = perp(pd), a2 = cross(pd, a1);
    const spread = mix(0.25, 1.25, open);
    for (let q = 0; q < 4; q++) {
      const ang = q * Math.PI * 0.5 + i;
      const out = norm(add(scale(a1, Math.cos(ang)), scale(a2, Math.sin(ang))));
      const tang = cross(pd, out);
      const td = norm(add(scale(out, Math.sin(spread)), scale(pd, Math.cos(spread))));
      const nn = norm(cross(tang, td));
      const v0 = sheet.vert(tipP, 0.5, 0, Part.flower, [1, 0, 0]);
      const v1 = sheet.vert(add(addScaled(tipP, td, ts * 0.55), scale(tang, ts * 0.42)), 1, 0.5, Part.flower, [1, 0, 0]);
      const v2 = sheet.vert(addScaled(tipP, td, ts), 0.5, 1, Part.flower, [1, 0, 0]);
      const v3 = sheet.vert(add(addScaled(tipP, td, ts * 0.55), scale(tang, -ts * 0.42)), 0, 0.5, Part.flower, [1, 0, 0]);
      for (const vv of [v0, v1, v2, v3]) {
        sheet.setNormal(vv, nn);
        sheet.meta[vv * 4] = row;
        sheet.meta[vv * 4 + 2] = w;
        sheet.meta[vv * 4 + 3] = 0;
        sheet.swayPos[vv * 3] = c[0];
        sheet.swayPos[vv * 3 + 1] = c[1];
        sheet.swayPos[vv * 3 + 2] = c[2];
      }
      sheet.tri(v0, v1, v2);
      sheet.tri(v0, v2, v3);
    }
    // central column with its anther head
    const colTip = addScaled(tipP, pd, ts * 0.75);
    const s0 = solid.nv;
    buildTube(solid, [tipP, addScaled(tipP, pd, ts * 0.45), colTip], [0.0003 * fs, 0.0003 * fs, 0.0007 * fs * mix(0.6, 1, open)], { part: Part.flower, sides: 4, organRow: row, sway: () => w, cap: true, localX: () => 2 });
    for (let vv = s0; vv < solid.nv; vv++) {
      solid.swayPos[vv * 3] = c[0];
      solid.swayPos[vv * 3 + 1] = c[1];
      solid.swayPos[vv * 3 + 2] = c[2];
    }
  }
}
