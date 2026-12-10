// Fixed surroundings the plant reacts to: pot, shelf, trellis, wall.
// Pure data shared by the growth engine (collisions, support) and the renderer.
// Origin = centre of the soil surface. Units are metres, y is up, +z faces the viewer.
import { type Vec3, clamp } from '../core/vec';

export const WORLD = {
  soilY: 0,
  potRimY: 0.02,
  potTopR: 0.135,
  potBotR: 0.095,
  potH: 0.17,
  potWall: 0.011,
  saucerR: 0.155,
  saucerH: 0.022,
  /** top surface of the stand's top shelf */
  shelfY: -0.172,
  shelfHalfW: 0.27,
  shelfBack: -0.19,
  shelfFront: 0.2,
  trellisZ: -0.17,
  trellisHalfW: 0.24,
  trellisSpringY: 0.86,
  trellisTopY: 1.1,
  barR: 0.0055,
  floorY: -1.02,
  wallZ: -0.52,
  ceilingY: 1.95,
  roomHalfW: 2.6,
} as const;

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

/** Height of the trellis arch at horizontal position x. */
export function archY(x: number): number {
  const u = clamp(x / WORLD.trellisHalfW, -1, 1);
  return WORLD.trellisSpringY + (WORLD.trellisTopY - WORLD.trellisSpringY) * Math.sqrt(Math.max(0, 1 - u * u));
}

export const TRELLIS_TAG = -2;

/** Rods of the trellis back, as capsules. The renderer draws exactly these. */
export function trellisBars(): Capsule[] {
  const W = WORLD, z = W.trellisZ, out: Capsule[] = [];
  const xs = [-1, -0.5, 0, 0.5, 1].map((u) => u * W.trellisHalfW);
  for (const x of xs) out.push({ a: [x, W.shelfY, z], b: [x, archY(x), z], r: W.barR, tag: TRELLIS_TAG, kind: CapKind.bar });
  for (const y of [0.13, 0.37, 0.61]) out.push({ a: [-W.trellisHalfW, y, z], b: [W.trellisHalfW, y, z], r: W.barR * 0.85, tag: TRELLIS_TAG, kind: CapKind.bar });
  out.push({ a: [-W.trellisHalfW, W.trellisSpringY, z], b: [W.trellisHalfW, W.trellisSpringY, z], r: W.barR * 0.85, tag: TRELLIS_TAG, kind: CapKind.bar });
  const n = 14;
  for (let i = 0; i < n; i++) {
    const x0 = W.trellisHalfW * Math.cos(Math.PI * (i / n)), x1 = W.trellisHalfW * Math.cos(Math.PI * ((i + 1) / n));
    out.push({ a: [x0, archY(x0), z], b: [x1, archY(x1), z], r: W.barR, tag: TRELLIS_TAG, kind: CapKind.bar });
  }
  return out;
}

/** Pot wall radius at height y. */
export function potRadiusAt(y: number): number {
  const t = clamp((y - (WORLD.potRimY - WORLD.potH)) / WORLD.potH, 0, 1);
  return WORLD.potBotR + (WORLD.potTopR - WORLD.potBotR) * t;
}

/**
 * How far a sphere (centre p, radius r) intrudes into the fixed solids:
 * soil, pot wall, saucer, shelf, back wall. 0 when clear.
 */
export function solidPenetration(p: Vec3, r: number): number {
  const W = WORLD;
  let pen = 0;
  const rho = Math.hypot(p[0], p[2]);
  // back wall
  pen = Math.max(pen, W.wallZ + 0.01 + r - p[2]);
  if (p[1] - r < W.potRimY) {
    const R = potRadiusAt(p[1]);
    if (rho < R - W.potWall) {
      // inside the pot: soil
      pen = Math.max(pen, W.soilY - (p[1] - r));
      pen = Math.max(pen, rho + r - (R - W.potWall) > 0 && p[1] < W.potRimY ? Math.min(rho + r - (R - W.potWall), W.potRimY - (p[1] - r)) : 0);
    } else if (p[1] > W.potRimY - W.potH - 0.001) {
      // the wall itself, or just outside it
      const d = rho - R;
      if (d < r) pen = Math.max(pen, Math.min(r - d, W.potRimY - (p[1] - r)));
    }
  }
  // saucer
  if (p[1] - r < W.shelfY + W.saucerH && rho < W.saucerR + r) pen = Math.max(pen, Math.min(W.shelfY + W.saucerH - (p[1] - r), W.saucerR + r - rho));
  // shelf top
  if (Math.abs(p[0]) < W.shelfHalfW + r && p[2] > W.shelfBack - r && p[2] < W.shelfFront + r && p[1] > W.shelfY - 0.03) pen = Math.max(pen, W.shelfY - (p[1] - r));
  return Math.max(0, pen);
}

/** Height of the surface an object would rest on at (x,z): soil, shelf, or null if nothing is there. */
export function restingSurface(x: number, z: number, r: number): number | null {
  const W = WORLD;
  const rho = Math.hypot(x, z);
  if (rho + r < W.potTopR - W.potWall - 0.004) return W.soilY;
  if (rho - r > W.saucerR + 0.004 && Math.abs(x) + r < W.shelfHalfW && z - r > W.shelfBack + 0.02 && z + r < W.shelfFront) return W.shelfY;
  return null;
}
