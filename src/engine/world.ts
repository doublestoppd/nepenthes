// Fixed surroundings the plant reacts to: the pot, the pedestal it stands on, and the trellis stuck in the pot.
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
  /** how far the rolled lip stands out from the wall */
  potLip: 0.008,
  /** how far the moss can stand above soilY */
  soilMound: 0.004,
  saucerR: 0.155,
  saucerH: 0.022,
  /** top surface of the pedestal (the name is from when the pot stood on a shelf) */
  shelfY: -0.172,
  /** radius of the pedestal's round top */
  pedestalR: 0.25,
  /** the trellis is a flat panel standing in the soil toward the back of the pot */
  trellisZ: -0.085,
  /** half its width at full spread, and at soil level where its feet stand inside the pot */
  trellisHalfW: 0.23,
  trellisFootHalfW: 0.11,
  /** height by which it has spread to full width */
  trellisSpreadY: 0.42,
  trellisSpringY: 0.84,
  trellisTopY: 1.06,
  barR: 0.0055,
  floorY: -1.02,
  /** height the lamp's cord comes down from */
  ceilingY: 1.95,
} as const;

/** WORLD as it was laid out before the pot got its own trellis. A plant saved in an older world is regrown. */
export const WORLD_VERSION = 2;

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

/** Half-width of the trellis panel at height y: it fans out from its feet in the pot to full width. */
export function trellisHalfWAt(y: number): number {
  const W = WORLD, t = clamp(y / W.trellisSpreadY, 0, 1);
  return W.trellisFootHalfW + (W.trellisHalfW - W.trellisFootHalfW) * t * t * (3 - 2 * t);
}

/** How far below the soil the trellis's feet go. */
export const TRELLIS_FOOT_DEPTH = 0.11;

/**
 * Rods of the trellis, as capsules. The renderer draws exactly these.
 * Five uprights fan out from the pot; the three inner ones stand in the soil, the outer two start at the first rail.
 */
export function trellisBars(): Capsule[] {
  const W = WORLD, z = W.trellisZ, out: Capsule[] = [];
  const rails = [0.13, 0.37, 0.61];
  const push = (a: Vec3, b: Vec3, r: number): void => {
    out.push({ a, b, r, tag: TRELLIS_TAG, kind: CapKind.bar });
  };
  for (const u of [-1, -0.5, 0, 0.5, 1]) {
    const y0 = Math.abs(u) > 0.75 ? rails[0]! : -TRELLIS_FOOT_DEPTH;
    // the fan is a gentle curve, laid out in short straight pieces; above it the upright runs straight to the arch
    const ys: number[] = [y0];
    for (let k = 1; k <= 8; k++) {
      const y = (k / 8) * W.trellisSpreadY;
      if (y > y0 + 0.01) ys.push(y);
    }
    ys.push(archY(u * W.trellisHalfW));
    for (let k = 0; k + 1 < ys.length; k++) push([u * trellisHalfWAt(ys[k]!), ys[k]!, z], [u * trellisHalfWAt(ys[k + 1]!), ys[k + 1]!, z], W.barR);
  }
  for (const y of rails) push([-trellisHalfWAt(y), y, z], [trellisHalfWAt(y), y, z], W.barR * 0.85);
  push([-W.trellisHalfW, W.trellisSpringY, z], [W.trellisHalfW, W.trellisSpringY, z], W.barR * 0.85);
  const n = 14;
  for (let i = 0; i < n; i++) {
    const x0 = W.trellisHalfW * Math.cos(Math.PI * (i / n)), x1 = W.trellisHalfW * Math.cos(Math.PI * ((i + 1) / n));
    push([x0, archY(x0), z], [x1, archY(x1), z], W.barR);
  }
  return out;
}

/** Pot wall radius at height y. */
export function potRadiusAt(y: number): number {
  const t = clamp((y - (WORLD.potRimY - WORLD.potH)) / WORLD.potH, 0, 1);
  return WORLD.potBotR + (WORLD.potTopR - WORLD.potBotR) * t;
}

/** Outside radius of the pot at height y, including the rolled lip the renderer draws round the top. */
export function potOuterAt(y: number): number {
  return potRadiusAt(y) + (y > WORLD.potRimY - 0.03 ? WORLD.potLip : 0);
}

/**
 * How far a sphere (centre p, radius r) intrudes into the fixed solids:
 * soil, pot wall, saucer, pedestal top. 0 when clear.
 */
export function solidPenetration(p: Vec3, r: number): number {
  const W = WORLD;
  let pen = 0;
  const rho = Math.hypot(p[0], p[2]);
  if (p[1] >= W.potRimY && p[1] - r < W.potRimY) {
    // above the pot, reaching down onto its rim: the rim is a flat ring between the inner and outer edges
    const inner = W.potTopR - W.potWall, outer = W.potTopR + W.potLip;
    const dx = rho < inner ? inner - rho : rho > outer ? rho - outer : 0;
    pen = Math.max(pen, r - Math.hypot(dx, p[1] - W.potRimY));
  }
  if (p[1] - r < W.potRimY) {
    const inner = potRadiusAt(Math.min(p[1], W.potRimY)) - W.potWall;
    if (rho < inner) {
      // inside the pot: the moss stands a little proud of the nominal soil level
      pen = Math.max(pen, W.soilY + W.soilMound - (p[1] - r));
      pen = Math.max(pen, rho + r - inner > 0 && p[1] < W.potRimY ? Math.min(rho + r - inner, W.potRimY - (p[1] - r)) : 0);
    } else if (p[1] > W.potRimY - W.potH - 0.001) {
      // the wall itself, or just outside it: measured to the widest the pot gets over the sphere's height
      const top = Math.min(p[1] + r, W.potRimY - 0.0005);
      const d = rho - Math.max(potOuterAt(p[1]), potOuterAt(top));
      if (d < r) pen = Math.max(pen, Math.min(r - d, W.potRimY - (p[1] - r)));
    }
  }
  // saucer
  if (p[1] - r < W.shelfY + W.saucerH && rho < W.saucerR + r) pen = Math.max(pen, Math.min(W.shelfY + W.saucerH - (p[1] - r), W.saucerR + r - rho));
  // pedestal top
  if (rho < W.pedestalR + r && p[1] > W.shelfY - 0.03) pen = Math.max(pen, W.shelfY - (p[1] - r));
  return Math.max(0, pen);
}

/** Height of the surface an object would rest on at (x,z): soil, pedestal top, or null if nothing is there. */
export function restingSurface(x: number, z: number, r: number): number | null {
  const W = WORLD;
  const rho = Math.hypot(x, z);
  if (rho + r < W.potTopR - W.potWall - 0.004) return W.soilY + W.soilMound;
  if (rho - r > W.saucerR + 0.004 && rho + r < W.pedestalR - 0.004) return W.shelfY;
  return null;
}
