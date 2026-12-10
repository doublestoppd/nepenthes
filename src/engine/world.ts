// Fixed surroundings the plant reacts to: the mossy ground it is rooted in and the shrub it climbs.
// Pure data shared by the growth engine (collisions, support) and the renderer.
// Origin = where the plant comes out of the moss. Units are metres, y is up.
import { type Vec3, clamp } from '../core/vec';

export const WORLD = {
  soilY: 0,
  /** how far the moss can stand above the ground surface */
  soilMound: 0.004,
  /** the shrub's stems stand roughly in a plane just behind the plant */
  supportZ: -0.085,
  /** half its width at full spread, and at the ground where its stems come up close together */
  supportHalfW: 0.23,
  supportFootHalfW: 0.11,
  /** height by which it has spread to full width */
  supportSpreadY: 0.42,
  supportSpringY: 0.84,
  supportTopY: 1.06,
  /** typical radius of one of its stems */
  barR: 0.006,
} as const;

/** Layout of the surroundings. A plant saved in an older layout (pot and trellis) is regrown here. */
export const WORLD_VERSION = 4;

export interface Capsule {
  a: Vec3;
  b: Vec3;
  r: number;
  /** owner tag, so an organ can ignore its own parts */
  tag: number;
  /** what it is a part of */
  kind?: CapKind;
}
export const enum CapKind { stem = 0, bar = 1, leaf = 2, pitcher = 3, tendril = 4 }

/** Height the shrub reaches at horizontal position x: the plant stops climbing there. */
export function archY(x: number): number {
  const u = clamp(x / WORLD.supportHalfW, -1, 1);
  return WORLD.supportSpringY + (WORLD.supportTopY - WORLD.supportSpringY) * Math.sqrt(Math.max(0, 1 - u * u));
}

export const SUPPORT_TAG = -2;

/** Half-width of the shrub at height y: its stems fan out from the ground to full width. */
export function supportHalfWAt(y: number): number {
  const W = WORLD, t = clamp(y / W.supportSpreadY, 0, 1);
  return W.supportFootHalfW + (W.supportHalfW - W.supportFootHalfW) * t * t * (3 - 2 * t);
}

/** One woody stem or twig of the shrub: a crooked line of points with a radius at each. */
export interface SupportStem {
  pts: Vec3[];
  r: number[];
}

/**
 * The shrub the plant scrambles up: five crooked stems rising out of the moss and fanning apart, with side twigs that
 * cross from one stem to the next. Always the same shrub (it does not depend on the plant's seed).
 */
export function supportShape(): SupportStem[] {
  const W = WORLD, out: SupportStem[] = [];
  let seed = 20231;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const stems: { x: (y: number) => number; z: (y: number) => number; top: number }[] = [];
  for (const u of [-1, -0.5, 0, 0.5, 1]) {
    const p1 = rnd() * 6.3, p2 = rnd() * 6.3, p3 = rnd() * 6.3, p4 = rnd() * 6.3;
    const top = archY(u * W.supportHalfW) - rnd() * 0.05;
    // the wobble dies out toward the ground so the stems come up where the layout says
    const x = (y: number): number => u * supportHalfWAt(y) + clamp(y / 0.15, 0, 1) * (0.013 * Math.sin(y * 12 + p1) + 0.006 * Math.sin(y * 27 + p2));
    const z = (y: number): number => W.supportZ + clamp(y / 0.15, 0, 1) * (0.011 * Math.sin(y * 10 + p3) + 0.005 * Math.sin(y * 23 + p4));
    stems.push({ x, z, top });
    const n = Math.ceil((top + 0.06) / 0.055), pts: Vec3[] = [], r: number[] = [];
    const r0 = u === 0 ? 0.0095 : 0.008;
    for (let k = 0; k <= n; k++) {
      const y = -0.06 + ((top + 0.06) * k) / n;
      pts.push([x(y), y, z(y)]);
      r.push(r0 + (0.004 - r0) * clamp(y / top, 0, 1));
    }
    out.push({ pts, r });
  }
  // side twigs: each leaves one stem and slants up past its neighbour, ending a little beyond it
  for (let i = 0; i + 1 < stems.length; i++) {
    let y = 0.13 + rnd() * 0.1;
    let flip = rnd() < 0.5;
    while (y < Math.min(stems[i]!.top, stems[i + 1]!.top) - 0.16) {
      const from = flip ? stems[i + 1]! : stems[i]!, to = flip ? stems[i]! : stems[i + 1]!;
      const rise = 0.05 + rnd() * 0.07, y1 = y + rise;
      const a: Vec3 = [from.x(y), y, from.z(y)], b: Vec3 = [to.x(y1), y1, to.z(y1)];
      const over = 1 + (0.025 + rnd() * 0.035) / Math.hypot(b[0] - a[0], b[1] - a[1]);
      const pts: Vec3[] = [], r: number[] = [];
      for (let k = 0; k <= 4; k++) {
        const t = (k / 4) * over;
        // a slight sag in the middle
        pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 0.008 * Math.sin(Math.PI * Math.min(1, t)), a[2] + (b[2] - a[2]) * t]);
        r.push(0.0045 - 0.0012 * (k / 4));
      }
      out.push({ pts, r });
      y += 0.2 + rnd() * 0.1;
      flip = !flip;
    }
  }
  return out;
}

/** The shrub as capsules, for collisions and for tendrils to grip. The renderer draws the same lines as smooth wood. */
export function supportStems(): Capsule[] {
  const out: Capsule[] = [];
  for (const s of supportShape()) {
    for (let k = 0; k + 1 < s.pts.length; k++) out.push({ a: s.pts[k]!, b: s.pts[k + 1]!, r: (s.r[k]! + s.r[k + 1]!) / 2, tag: SUPPORT_TAG, kind: CapKind.bar });
  }
  return out;
}

const sm = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Height of the ground at (x, z). The plant stands on a low mossy hummock on a ridge: the ground is gently lumpy near
 * it and falls away all round, then rolls on into the forest.
 */
export function terrainY(x: number, z: number): number {
  const rho = Math.hypot(x, z);
  const lumps = 0.006 * (Math.sin(9 * x + 1) * Math.cos(8 * z + 2) - Math.sin(1) * Math.cos(2)) + 0.004 * Math.sin(17 * x - 3 * z);
  const hummock = -0.05 * sm(0.12, 0.7, rho);
  const far = sm(0.8, 5, rho);
  const roll = 0.22 * Math.sin(0.55 * x + 1.3) * Math.cos(0.47 * z - 0.4) + 0.12 * Math.sin(1.3 * x - 0.9 * z + 2);
  // rougher ground away from the plant: hummocks and hollows a stride across
  const rough = 0.07 * Math.sin(3.1 * x + 0.7 * z + 0.5) * Math.sin(2.7 * z - 1.1 * x + 1.9) + 0.035 * Math.sin(6.3 * x - 2.2 * z) * Math.cos(5.1 * z + 1.7 * x);
  return lumps * (1 - 0.5 * far) + rough * far + hummock - 0.5 * far + roll * sm(1.5, 6, rho) - 0.9 * sm(7, 16, rho) * (0.5 + 0.5 * Math.sin(0.21 * x + 0.5));
}

/** How far a sphere (centre p, radius r) sinks into the ground. 0 when clear. */
export function solidPenetration(p: Vec3, r: number): number {
  return Math.max(0, terrainY(p[0], p[2]) + WORLD.soilMound - (p[1] - r));
}

/** Height of the moss an object would rest on at (x, z). */
export function restingSurface(x: number, z: number, _r: number): number {
  return terrainY(x, z) + WORLD.soilMound;
}
