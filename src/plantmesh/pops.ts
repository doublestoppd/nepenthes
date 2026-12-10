// Finds the instants at which a growing part's mesh jumps instead of moving smoothly.
// A measuring tool for the growth drawing code (and its tests); nothing in the game depends on it.
import { MeshBuilder } from '../geom/mesh';
import type { Axis, LeafOrgan } from '../engine/types';
import { buildAxis, buildLeafUnit } from './assemble';

export interface Pop {
  /** time of the jump, days */
  t: number;
  /** how far the surface jumps, metres */
  size: number;
}

function cloud(build: (solid: MeshBuilder, sheet: MeshBuilder) => void): Float32Array {
  const solid = new MeshBuilder(4096, 16384), sheet = new MeshBuilder(2048, 8192);
  build(solid, sheet);
  const out = new Float32Array((solid.nv + sheet.nv) * 3);
  out.set(solid.position.subarray(0, solid.nv * 3));
  out.set(sheet.position.subarray(0, sheet.nv * 3), solid.nv * 3);
  return out;
}

/** Largest distance from a vertex of one cloud to the nearest vertex of the other, both ways. */
function apart(a: Float32Array, b: Float32Array): number {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0 || b.length === 0) {
    // one of them is not there at all: the jump is the size of the other
    const c = a.length ? a : b;
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < c.length; i += 3) for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, c[i + k]!);
      hi[k] = Math.max(hi[k]!, c[i + k]!);
    }
    return Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
  }
  const oneWay = (p: Float32Array, q: Float32Array): number => {
    let worst = 0;
    const step = Math.max(3, Math.floor(p.length / 3 / 500) * 3);
    for (let i = 0; i < p.length; i += step) {
      const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!;
      let best = 1e18;
      for (let j = 0; j < q.length; j += 3) {
        const dx = q[j]! - x, dy = q[j + 1]! - y, dz = q[j + 2]! - z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      if (best > worst) worst = best;
    }
    return Math.sqrt(worst);
  };
  return Math.max(oneWay(a, b), oneWay(b, a));
}

/**
 * Scan [t0, t1] for jumps. Smooth growth moves the surface in proportion to the time step, so a change that does not
 * shrink when the step is cut down is a jump.
 */
export function findPops(at: (t: number) => Float32Array, t0: number, t1: number, h = 0.05, minSize = 0.00025): Pop[] {
  const pops: Pop[] = [];
  let prev = at(t0);
  for (let t = t0; t < t1; t += h) {
    const next = at(t + h);
    const d = apart(prev, next);
    if (d > minSize) {
      // close in on the instant
      let lo = t, hi = t + h, cLo = prev, cHi = next, size = d;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) / 2, cMid = at(mid);
        const dA = apart(cLo, cMid), dB = apart(cMid, cHi);
        if (dA >= dB) { hi = mid; cHi = cMid; size = dA; } else { lo = mid; cLo = cMid; size = dB; }
      }
      if (size > minSize) pops.push({ t: (lo + hi) / 2, size });
    }
    prev = next;
  }
  return pops;
}

export const leafCloud = (leaf: LeafOrgan) => (t: number): Float32Array => (t >= leaf.shedAt ? new Float32Array(0) : cloud((s, sh) => void buildLeafUnit(s, sh, leaf, Math.max(t, leaf.bornAt + 1e-6))));
export const axisCloud = (axis: Axis) => (t: number): Float32Array => cloud((s) => buildAxis(s, axis, t));
