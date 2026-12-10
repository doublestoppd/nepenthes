// Pitcher: a hollow vessel swept along a bent axis, with an oblique mouth,
// peristome, hinged lid, optional wings, interior and fluid. Pure maths.
import { type Frame, type Vec3, add, addScaled, clamp, clamp01, cross, dot, framePoint, mix, norm, scale, smoothstep, sub } from '../core/vec';
import { hash2 } from '../core/rng';
import { MeshBuilder, Part } from './mesh';

export type PitcherFamily = 'squat' | 'tubular' | 'funnel' | 'trumpet' | 'goblet' | 'waisted' | 'urn' | 'flask' | 'bell' | 'slender' | 'hourglass' | 'barrel' | 'globe';
export type LidShape = 'ovate' | 'round' | 'narrow' | 'heart' | 'spade' | 'tongue';
export const PITCHER_FAMILIES: readonly PitcherFamily[] = ['squat', 'tubular', 'funnel', 'trumpet', 'goblet', 'waisted', 'urn', 'flask', 'bell', 'slender', 'hourglass', 'barrel', 'globe'];
export const LID_SHAPES: readonly LidShape[] = ['ovate', 'round', 'narrow', 'heart', 'spade', 'tongue'];

export const PROFILE_KNOTS = 9;

/** Everything that fixes a pitcher's final form. Decided once, at birth. Lengths in metres unless noted. */
export interface PitcherShape {
  family: PitcherFamily;
  /** axis length from the tendril join to the centre of the mouth */
  height: number;
  /** radius / height at PROFILE_KNOTS stations along the axis */
  profile: number[];
  /** angle (rad) between the incoming tendril and the upright body axis */
  bendAngle: number;
  /** +1 tendril joins at the front (lower pitchers), -1 at the back (upper pitchers) */
  hip: 1 | -1;
  /** slope of the mouth plane, rad (0 = level) */
  mouthTilt: number;
  /** extra rise of the neck at the back, / height */
  neck: number;
  /** peristome width / height */
  periWidth: number;
  /** how much the peristome widens toward the back (0..1.5) */
  periWiden: number;
  /** droop of the outer edge, rad */
  periFlare: number;
  ribs: number;
  lid: LidShape;
  /** lid length relative to the mouth length */
  lidLen: number;
  /** lid half-width relative to the mouth half-width */
  lidWid: number;
  lidDome: number;
  /** final elevation of the open lid above horizontal, rad */
  lidRise: number;
  /** spur length / height */
  spur: number;
  /** wing width / height (0 = no wings) */
  wings: number;
  /** fringe filament length relative to wing width */
  fringe: number;
  /** wall thickness / height */
  wall: number;
  /** fluid level along the axis, 0..1 */
  fluid: number;
  /** radius of the tendril where it joins, metres */
  baseRadius: number;
  /** per-pitcher integer for small deterministic irregularities */
  quirk: number;
}

export interface PitcherPose {
  /** 0 = tiny bud, 1 = full size */
  grow: number;
  /** 0 = lid sealed over the mouth, 1 = fully raised */
  lidOpen: number;
  /** 0 = fresh, 1 = fully withered */
  wither: number;
}

export interface PitcherDetail {
  radial: number;
  rings: number;
}

export interface PitcherAnchors {
  /** lid hinge, world */
  hinge: Vec3;
  /** centre of the mouth, world */
  mouth: Vec3;
  /** a point inside the body above the fluid, world (prey target) */
  throat: Vec3;
}

/** Base profiles (radius / height). Station 0 is replaced by the tendril radius. */
export const FAMILY_PROFILES: Record<PitcherFamily, number[]> = {
  squat: [0.02, 0.055, 0.2, 0.33, 0.385, 0.385, 0.35, 0.3, 0.275],
  tubular: [0.02, 0.05, 0.11, 0.15, 0.158, 0.146, 0.138, 0.14, 0.148],
  funnel: [0.015, 0.032, 0.058, 0.085, 0.11, 0.135, 0.16, 0.186, 0.212],
  trumpet: [0.012, 0.024, 0.034, 0.044, 0.058, 0.082, 0.125, 0.19, 0.275],
  goblet: [0.012, 0.028, 0.042, 0.07, 0.16, 0.235, 0.265, 0.268, 0.258],
  waisted: [0.02, 0.055, 0.17, 0.215, 0.185, 0.142, 0.134, 0.158, 0.2],
  // a round belly drawn in to a neck, then a flared lip
  urn: [0.02, 0.07, 0.2, 0.285, 0.3, 0.245, 0.165, 0.15, 0.2],
  // a bulb with a long narrow neck
  flask: [0.02, 0.08, 0.235, 0.295, 0.235, 0.135, 0.09, 0.084, 0.105],
  // opening steadily and then throwing the mouth wide
  bell: [0.012, 0.03, 0.06, 0.105, 0.16, 0.21, 0.25, 0.295, 0.36],
  // a thin tube, barely wider at the mouth
  slender: [0.012, 0.03, 0.055, 0.07, 0.078, 0.08, 0.08, 0.083, 0.092],
  // pinched hard in the middle, as wide above as below
  hourglass: [0.02, 0.06, 0.2, 0.255, 0.19, 0.105, 0.12, 0.2, 0.265],
  // fullest at the middle, closing a little toward the mouth
  barrel: [0.02, 0.07, 0.17, 0.23, 0.26, 0.265, 0.25, 0.22, 0.19],
  // nearly a ball, with a small mouth
  globe: [0.02, 0.09, 0.28, 0.375, 0.4, 0.385, 0.32, 0.24, 0.19],
};

/** Fraction of the axis taken by the bend at the base. */
const BEND_FRACTION = 0.11;

function profileAt(profile: readonly number[], a: number): number {
  const n = profile.length - 1;
  if (a >= 1) {
    const slope = (profile[n]! - profile[n - 1]!) * n;
    return profile[n]! + slope * (a - 1) * 0.35;
  }
  const x = clamp(a, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(x));
  const t = x - i;
  const p0 = profile[Math.max(0, i - 1)]!, p1 = profile[i]!, p2 = profile[i + 1]!, p3 = profile[Math.min(n, i + 2)]!;
  const t2 = t * t, t3 = t2 * t;
  return Math.max(0.004, 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3));
}

/** Cheap smooth periodic noise for wither crumpling. */
function wobble(u: number, v: number, seed: number): number {
  const a = (seed % 97) * 0.13, b = (seed % 53) * 0.29;
  return 0.5 * Math.sin(u * 6.2832 * 3 + a + v * 9) + 0.3 * Math.sin(u * 6.2832 * 7 + b - v * 17) + 0.2 * Math.sin(u * 6.2832 * 11 + v * 31 + a * 2);
}

/** Geometry helper shared by the mesh builder and by the engine (for collision and placement). */
export class PitcherForm {
  readonly H: number;
  readonly vb = BEND_FRACTION;
  readonly Rb: number;
  readonly phi0: number;
  readonly centre: Vec3;
  readonly top: Vec3;
  readonly profile: number[];
  readonly tiltM: number;
  readonly inflate: number;
  readonly club: number;
  readonly closed: number;
  readonly wither: number;
  readonly seed: number;

  constructor(readonly shape: PitcherShape, readonly pose: PitcherPose) {
    const g = clamp01(pose.grow);
    const e = g * g * (3 - 2 * g);
    // A pitcher starts as a nub no longer than the tendril is thick and lengthens from there, so it emerges
    // from the tendril tip instead of appearing at some small size.
    // (it begins inside the tendril's rounded tip, which is kept until the bud has grown out through it)
    const nub = shape.baseRadius * 0.06;
    this.H = mix(nub, shape.height, e);
    // the young bud is a slim club, a little fuller than its eventual proportions would give at that size
    this.closed = 1 - smoothstep(0.15, 0.7, g);
    this.club = (1 - smoothstep(0.12, 0.55, g)) * clamp01((this.H / shape.baseRadius - 1.6) / 5);
    this.inflate = mix(0.42, 1, smoothstep(0.25, 1, g));
    this.wither = clamp01(pose.wither);
    this.seed = shape.quirk;
    const beta = shape.bendAngle;
    this.Rb = this.vb / beta; // in units of H
    this.phi0 = Math.PI / 2 - beta;
    // centre of the bend arc, so that the axis starts at the origin
    this.centre = [0, this.Rb * Math.cos(this.phi0), shape.hip * this.Rb * Math.sin(this.phi0)];
    this.profile = shape.profile.slice();
    // The base is as thick as the tendril it grows from at every stage: the tendril is full size long before the
    // pitcher is, so a young pitcher is a slight swelling on its end, not a small copy with a thin neck.
    this.profile[0] = shape.baseRadius / this.H;
    this.tiltM = Math.tan(shape.mouthTilt) * this.profile[this.profile.length - 1]! * this.inflate;
    const q = this.seed;
    this.leanX = ((q % 11) / 10 - 0.5) * 0.07;
    this.leanZ = ((q % 7) / 6 - 0.5) * 0.09 - shape.hip * 0.02;
    this.hipAmt = 0.03 + 0.05 * ((q % 13) / 12);
    this.hipAt = 0.26 + 0.1 * ((q % 17) / 16);
    this.growClamped = clamp01(pose.grow);
    this.tipK = 0.7 + 0.28 * (1 - smoothstep(0, 0.12, this.growClamped));
    this.fill = 0.06 + 0.05 * ((q % 19) / 18);
    this.sway2 = ((q % 23) / 22 - 0.5) * 0.05;
    this.und1 = (q % 29) * 0.21;
    this.und2 = (q % 31) * 0.2;
    this.cave = (q % 37) * 0.17;
    this.pleats = 7 + (q % 5);
    this.top = this.axis(1);
  }
  private leanX = 0;
  private leanZ = 0;
  private hipAmt = 0;
  private hipAt = 0;
  private growClamped = 0;
  private tipK = 0;
  private fill = 0;
  private sway2 = 0;
  private und1 = 0;
  private und2 = 0;
  private cave = 0;
  private pleats = 8;

  /** Axis position (metres, pitcher-local) at arc fraction a. */
  axis(a: number): Vec3 {
    const { Rb, vb, phi0, centre, H } = this;
    const hip = this.shape.hip;
    if (a < vb) {
      const phi = phi0 + (a / vb) * this.shape.bendAngle;
      return [0, (centre[1] - Rb * Math.cos(phi)) * H, (centre[2] - hip * Rb * Math.sin(phi)) * H];
    }
    // the body is never a straight tube: it leans a little, to one side and fore or aft, and comes back under the mouth
    // (one bow, and a slighter S on top of it, so the two sides of the silhouette are never mirror images)
    const s = (a - vb) / (1 - vb), sc = clamp(s, 0, 1), bow = Math.sin(Math.PI * sc);
    const ess = Math.sin(2 * Math.PI * sc) * sc * (1 - sc) * 4;
    return [(this.leanX * bow + this.sway2 * ess) * H, (centre[1] + (a - vb)) * H, (centre[2] - hip * Rb + this.leanZ * bow) * H];
  }
  tangent(a: number): Vec3 {
    if (a < this.vb) {
      const phi = this.phi0 + (a / this.vb) * this.shape.bendAngle;
      return [0, Math.sin(phi), -this.shape.hip * Math.cos(phi)];
    }
    return [0, 1, 0];
  }
  /** Body radius (metres) at arc fraction a, including development and wither. */
  radius(a: number, u = 0): number {
    // The foot is rounded, not a cone drawn to a point: low down, the body takes its width from a little further up.
    let r = profileAt(this.profile, a < 0.45 ? a + this.fill * Math.sin(Math.PI * a / 0.45) * Math.min(1, a / 0.08) : a);
    // keep the bend from folding into itself
    if (a < this.vb * 1.2) r = Math.min(r, this.Rb * 0.9);
    const base = this.profile[0]!;
    const infl = mix(1, this.inflate, smoothstep(0.02, 0.3, a));
    // leave the tendril with no step and no kink: the swelling starts from zero slope
    r = base + (r - base) * infl * smoothstep(0, 0.09, a);
    // no real pitcher is a perfect solid of revolution: a fuller belly in front and a couple of soft lobes,
    // fading out toward the tendril and the mouth so the rim, peristome and lid are unaffected
    const env = smoothstep(0.08, 0.3, a) * (1 - smoothstep(0.7, 0.92, a));
    if (env > 0) {
      const th = u * 6.2832, q = this.seed % 628;
      // (fuller in front, flatter behind, a little compressed from side to side)
      // and the width itself wanders a little along the length: nothing grown is turned on a lathe
      r *= 1 + env * (0.07 * Math.cos(th) + 0.035 * Math.cos(2 * th) + 0.04 * Math.sin(2 * th + q * 0.01 + a * 2.5) + 0.024 * Math.sin(3 * th + q * 0.023 - a * 4) + 0.016 * Math.sin(a * 10 + this.und1 + 1.5 * Math.sin(th)) + 0.01 * Math.sin(a * 21 + this.und2 - th));
    }
    {
      // Soften the profile so no pitcher is a ruled cone or cylinder: a slight hip low down, a waist under the mouth
      // before the rim turns out, and on wingless pitchers the two low ridges where the wings would run.
      const dh = (a - this.hipAt) / 0.13, dw = (a - 0.9) / 0.055;
      const dh2 = dh * dh, dw2 = dw * dw;
      if (dh2 < 9 || dw2 < 9) r *= 1 + (this.hipAmt * (dh2 < 9 ? Math.exp(-dh2) : 0) - 0.04 * (dw2 < 9 ? Math.exp(-dw2) : 0)) * smoothstep(0.06, 0.2, a);
      if (this.shape.wings <= 0.002 && a > 0.15 && a < 0.95) {
        // (1 - cos x is x * x / 2 near 0, which saves the angle wrapping)
        const th = u * 6.2832;
        const c1 = 1 - Math.cos(th - 0.34), c2 = 1 - Math.cos(th + 0.34);
        if (c1 < 0.08 || c2 < 0.08) r *= 1 + 0.02 * ((c1 < 0.08 ? Math.exp(-c1 / 0.00845) : 0) + (c2 < 0.08 ? Math.exp(-c2 / 0.00845) : 0)) * smoothstep(0.15, 0.4, a) * (1 - smoothstep(0.8, 0.95, a));
      }
    }
    if (this.wither > 0) {
      const w = this.wither * smoothstep(0.1, 0.9, a + this.wither * 0.6);
      // A dying pitcher does not shrink evenly. One flank caves in, the wall gathers into pleats along its length,
      // and the upper part, which dies first, collapses furthest.
      const th = u * 6.2832;
      const flank = Math.max(0, Math.cos(th - this.cave + a * 1.3));
      const pleat = Math.sin(th * this.pleats + 2.2 * Math.sin(a * 5 + this.cave)) * smoothstep(0.15, 0.4, a);
      r *= 1 - w * (0.24 + 0.18 * wobble(u, a, this.seed) + 0.26 * flank * flank * smoothstep(0.25, 0.8, a) + 0.07 * pleat);
    }
    const club = base * (1 + 0.45 * this.club * smoothstep(0, 0.4, a) * (1 - 0.45 * smoothstep(0.7, 1, a)));
    // a bud is sealed: its top draws in to a blunt point that only widens into a mouth as the pitcher fills out
    // (at the very start it comes to a point, like the bare tendril tip it grows from)
    const tip = this.closed > 0 && a > 0.55 ? 1 - this.tipK * this.closed * Math.pow(smoothstep(0.55, 1, a), 1.4) : 1;
    return Math.max(r, base * 0.999, club) * tip * this.H;
  }
  /** Extra axis length (fraction) of the rim at angle theta: oblique mouth plus neck. */
  rimOffset(theta: number): number {
    const c = Math.cos(theta);
    const back = (1 - c) * 0.5;
    // the rim is not a plane: it sags at the sides between the front lip and the neck, more on one side than the other
    const sn = Math.sin(theta), q = this.seed;
    const sag = 0.024 * sn * sn * (1 + 0.5 * sn * ((q % 5) / 2 - 1));
    return -this.tiltM * c + this.shape.neck * Math.pow(back, 5) - sag * (1 - this.closed);
  }
  /** Axis fraction of grid vertex at ring fraction v and angle theta. */
  ringA(v: number, theta: number): number {
    const v0 = 0.42;
    const w = v > v0 ? Math.pow((v - v0) / (1 - v0), 2) : 0;
    return v + this.rimOffset(theta) * w;
  }
  /** Surface point at angle theta (0 = front, +z), axis fraction a, radius offset inward by inset metres. */
  surface(theta: number, a: number, inset = 0): Vec3 {
    const c = this.axis(a), t = this.tangent(a);
    // a negative inset is a wall thickness, never more than 40 % of the radius there
    const r0 = this.radius(a, theta / 6.2832);
    const r = inset < 0 ? r0 - Math.min(-inset, r0 * 0.4) : r0 - inset;
    const ct = Math.cos(theta), st = Math.sin(theta);
    // front direction A = X x T, side = X
    return [c[0] + r * st, c[1] + r * ct * -t[2], c[2] + r * ct * t[1]];
  }
  rim(theta: number, inset = 0): Vec3 {
    return this.surface(theta, this.ringA(1, theta), inset);
  }
  /** Widest radius of the body, metres. */
  maxRadius(): number {
    let m = 0;
    for (let i = 0; i <= 16; i++) m = Math.max(m, this.radius(i / 16));
    return m;
  }
  periWidthAt(theta: number): number {
    const s = this.shape;
    const back = (1 - Math.cos(theta)) * 0.5;
    const unroll = mix(0.3, 1, smoothstep(0.7, 1, this.pose.grow)) * mix(0.75, 1, clamp01(this.pose.lidOpen));
    const neckTaper = (1 - 0.55 * Math.pow(back, 6)) * (1 + 0.1 * Math.sin(2 * theta + (this.seed % 63) * 0.1));
    return s.periWidth * this.H * (1 + s.periWiden * back) * neckTaper * unroll * (1 - 0.85 * this.closed) * (1 - 0.4 * this.wither);
  }
}

function lidHalfWidth(shape: LidShape, t: number): number {
  switch (shape) {
    case 'ovate':
      return Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 0.65);
    case 'round':
      return Math.pow(Math.max(0, 1 - (2 * t - 1) * (2 * t - 1)), 0.5);
    case 'narrow':
      return 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.85)), 0.8);
    case 'heart':
      return Math.pow(Math.sin(Math.PI * Math.pow(0.13 + 0.87 * t, 0.8)), 0.7);
    case 'spade':
      // broadest just beyond the hinge, drawn out to a point
      return 1.05 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.5)), 0.9) * (1 - 0.25 * t);
    case 'tongue':
      // a long strap with nearly parallel sides and a rounded end
      return 0.42 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.9)), 0.3);
  }
}

/**
 * Build one pitcher into the builder, placed by `frame` (origin = tendril end,
 * y = up, z = front). Returns world-space anchors.
 */
/** The lowest and highest the fluid can stand in a pitcher of this shape, as fractions of its height. */
export function fluidRange(shape: PitcherShape): [number, number] {
  const hi = clamp(shape.fluid, BEND_FRACTION + 0.08, 0.8);
  return [Math.min(hi - 0.03, BEND_FRACTION + 0.05), hi];
}

export function buildPitcher(
  b: MeshBuilder,
  shape: PitcherShape,
  pose: PitcherPose,
  frame: Frame,
  detail: PitcherDetail,
  organRow: number,
  sway: { weight: number; rigid: number },
): PitcherAnchors {
  const F = new PitcherForm(shape, pose);
  const H = F.H;
  const v0 = b.nv;
  const nu = Math.max(8, detail.radial | 0);
  const nvTotal = Math.max(8, detail.rings | 0);
  const nb = Math.max(3, Math.round(nvTotal * 0.22));
  const ns = nvTotal - nb;
  const TAU = Math.PI * 2;
  const thetaOf = (i: number) => -Math.PI + (i / nu) * TAU;
  const vOf = (j: number) => (j <= nb ? (j / nb) * F.vb : F.vb + ((j - nb) / ns) * (1 - F.vb));
  const wall = shape.wall * H;
  // the rim's offset depends only on the column, and each vertex's place along the axis is wanted more than once
  const rimOff = new Float64Array(nu + 1);
  for (let i = 0; i <= nu; i++) rimOff[i] = F.rimOffset(thetaOf(i));
  const ringAi = (v: number, i: number): number => (v > 0.42 ? v + rimOff[i]! * ((v - 0.42) / 0.58) * ((v - 0.42) / 0.58) : v);
  let lastA = 0;

  // ---- body exterior
  b.grid(nu, nvTotal, (i, j) => F.surface(thetaOf(i), (lastA = ringAi(vOf(j), i))), {
    part: Part.body,
    wrapU: true,
    uv: (i, j) => [i / nu, vOf(j)],
    local: (i) => [i / nu, lastA, 0],
  });

  // ---- interior wall, from the rim down to the lowest the fluid can stand, and the fluid surface
  // The surface is built at its highest level. Each of its vertices also carries, in place of a normal, the step down
  // to where it would be at the lowest; the shader slides it between the two, so the level can change without the
  // mesh being rebuilt.
  const [fluidLo, fluidHi] = fluidRange(shape);
  const fluidA = fluidLo;
  const ni = Math.max(5, Math.round(nvTotal * 0.5));
  const innerK = new Float64Array(ni + 1);
  for (let j = 0; j <= ni; j++) innerK[j] = Math.pow(j / ni, 0.8);
  const innerA = (j: number, i: number) => mix(fluidA, 1 + rimOff[i]!, innerK[j]!);
  const front = Math.round(nu / 2);
  b.grid(nu, ni, (i, j) => F.surface(thetaOf(i), (lastA = innerA(j, i)), -wall), {
    part: Part.interior,
    wrapU: true,
    flip: true,
    uv: (i, j) => [i / nu, innerA(j, front)],
    local: (i, j) => [i / nu, lastA, (1 - j / ni)],
  });
  {
    // the surface at level a: its centre and its edge, just inside the wall
    const ringAt = (a: number): { c: Vec3; ring: Vec3[] } => {
      const c = F.axis(a), ring: Vec3[] = [];
      for (let i = 0; i <= nu; i++) {
        const p = F.surface(thetaOf(i), a, Math.min(wall, F.radius(a) * 0.4) * 0.98);
        ring.push([p[0], c[1], p[2]]);
      }
      return { c, ring };
    };
    const lo = ringAt(fluidLo), hi = ringAt(fluidHi);
    // Between the two the edge moves in a straight line, the wall does not. Draw both edges in by whatever it takes
    // for the surface to stay inside the vessel at every level in between (the gap this can leave at the wall is
    // filled by the wall itself, which is shaded as fluid below the level).
    let fit = 1;
    for (const u of [0.25, 0.5, 0.75]) {
      const mid = ringAt(mix(fluidLo, fluidHi, u));
      for (let i = 0; i < nu; i++) {
        const qx = mix(lo.ring[i]![0], hi.ring[i]![0], u) - mid.c[0], qz = mix(lo.ring[i]![2], hi.ring[i]![2], u) - mid.c[2];
        const have = Math.hypot(mid.ring[i]![0] - mid.c[0], mid.ring[i]![2] - mid.c[2]), want = Math.hypot(qx, qz);
        if (want > 1e-9) fit = Math.min(fit, have / want);
      }
    }
    fit = clamp(fit * 0.985, 0.5, 1);
    const pull = (r: { c: Vec3; ring: Vec3[] }, p: Vec3): Vec3 => [r.c[0] + (p[0] - r.c[0]) * fit, p[1], r.c[2] + (p[2] - r.c[2]) * fit];
    const centreIdx = b.vert(hi.c, 0.5, 0.5, Part.fluid, [0.5, fluidHi, 0]);
    b.setNormal(centreIdx, sub(lo.c, hi.c));
    const first = b.nv;
    for (let i = 0; i <= nu; i++) {
      const ph = pull(hi, hi.ring[i]!), pl = pull(lo, lo.ring[i]!);
      const k = b.vert(ph, 0.5 + 0.5 * Math.sin(thetaOf(i)), 0.5 + 0.5 * Math.cos(thetaOf(i)), Part.fluid, [i / nu, fluidHi, 1]);
      b.setNormal(k, sub(pl, ph));
    }
    for (let i = 0; i < nu; i++) b.tri(centreIdx, first + i + 1, first + i);
  }

  // ---- peristome: a flattened closed tube following the rim
  const rimP: Vec3[] = [], rimT: Vec3[] = [], rimO: Vec3[] = [], rimN: Vec3[] = [];
  for (let i = 0; i <= nu; i++) rimP.push(F.rim(thetaOf(i)));
  for (let i = 0; i <= nu; i++) {
    const a = rimP[i === 0 ? nu - 1 : i - 1]!, c = rimP[i === nu ? 1 : i + 1]!;
    const T = norm(sub(c, a));
    const th = thetaOf(i);
    const radial: Vec3 = [Math.sin(th), 0, Math.cos(th)];
    const d = dot(radial, T);
    const O = norm([radial[0] - T[0] * d, radial[1] - T[1] * d, radial[2] - T[2] * d]);
    rimT.push(T);
    rimO.push(O);
    rimN.push(norm(cross(O, T)));
  }
  const K = nu >= 40 ? 10 : 8;
  const periThick = (th: number) => Math.max(F.periWidthAt(th) * 0.3, wall * 1.6);
  const periPoint = (i: number, psi: number): Vec3 => {
    const th = thetaOf(i);
    const w = F.periWidthAt(th);
    const inner = Math.max(w * 0.3, wall * 1.25);
    const ah = (w + inner) * 0.5; // horizontal semi-axis
    const cx = (w - inner) * 0.5;
    const t2 = periThick(th) * 0.5;
    // ellipse, slightly flattened on top
    const ex = cx + ah * Math.cos(psi);
    const sy = Math.sin(psi);
    const ey = t2 * (sy > 0 ? Math.pow(sy, 0.8) : -Math.pow(-sy, 0.9));
    // flare: rotate about the rim tangent so the outer edge droops
    const fl = shape.periFlare * smoothstep(0.75, 1, pose.grow);
    const cf = Math.cos(fl), sf = Math.sin(fl);
    const ox = ex * cf + ey * sf, oy = -ex * sf + ey * cf;
    const P = rimP[i]!, O = rimO[i]!, N = rimN[i]!;
    return [P[0] + O[0] * ox + N[0] * oy, P[1] + O[1] * ox + N[1] * oy, P[2] + O[2] * ox + N[2] * oy];
  };
  b.grid(nu, K, (i, j) => periPoint(i, (j / K) * TAU), {
    part: Part.peristome,
    wrapU: true,
    uv: (i, j) => [i / nu, j / K],
    local: (i, j) => [i / nu, 1, j / K],
  });

  // ---- lid
  const iBack = 0; // theta = -pi is the back
  const iFront = Math.round(nu / 2);
  const backTop = add(rimP[iBack]!, scale(rimN[iBack]!, periThick(Math.PI) * 0.5));
  const frontTop = add(rimP[iFront]!, scale(rimN[iFront]!, periThick(0) * 0.5));
  const hinge = backTop;
  const span = sub(frontTop, hinge);
  const mouthLen = Math.hypot(span[1], span[2]);
  const eClosed = Math.atan2(span[1], span[2]);
  const open = clamp01(pose.lidOpen);
  const eOpen = shape.lidRise - 0.7 * F.wither;
  const elev = mix(eClosed, eOpen, open * open * (3 - 2 * open));
  const fwd: Vec3 = [0, Math.sin(elev), Math.cos(elev)];
  const up: Vec3 = [0, Math.cos(elev), -Math.sin(elev)];
  const mouthHalf = F.radius(1) + F.periWidthAt(Math.PI / 2) * 0.5;
  const L = mouthLen * shape.lidLen * (shape.lid === 'round' ? 0.92 : 1) * (1 - 0.15 * F.wither);
  const W = mouthHalf * shape.lidWid * (shape.lid === 'round' ? 1.05 : 1) * (1 - 0.3 * F.wither);
  const nls = Math.max(6, Math.round(nu / 4)) * 2, nlt = Math.max(8, Math.round(nu / 2.5));
  const th0 = Math.max(0.0006 * Math.min(1, H / 0.012), L * 0.022);
  const dome = shape.lidDome * L * (1 + 0.8 * F.wither);
  const lidPoint = (i: number, j: number, side: 1 | -1): Vec3 => {
    const s = -1 + (2 * i) / nls;
    const t = mix(0.02, 0.985, j / nlt);
    const hw = W * lidHalfWidth(shape.lid, t);
    const x = s * hw;
    let z = t * L;
    if (shape.lid === 'heart') z -= L * 0.2 * s * s * Math.pow(1 - t, 3);
    let y = dome * Math.pow(4 * t * (1 - t), 0.7) * (1 - 0.85 * s * s);
    const thick = th0 * Math.sqrt(Math.max(0, 1 - s * s * s * s)) * Math.min(1, 0.15 + t * 6) * Math.min(1, (1 - t) * 8 + 0.1);
    y += side * thick * 0.5;
    if (side < 0) {
      // keel under the midline, strongest near the hinge
      const k = Math.exp(-Math.pow((s * hw) / (0.07 * W + 1e-6), 2));
      y -= th0 * 2.2 * k * Math.pow(1 - t, 1.5);
    }
    return [hinge[0] + x, hinge[1] + fwd[1] * z + up[1] * y, hinge[2] + fwd[2] * z + up[2] * y];
  };
  const circ = TAU * F.maxRadius() / mix(0.42, 1, 1); // matches body pattern scale
  const lidLocal = (_i: number, _j: number, p: Vec3): Vec3 => [0.5 + (p[0] - hinge[0]) / circ, 1.2 + (p[2] - hinge[2]) / H, 0];
  b.grid(nls, nlt, (i, j) => lidPoint(i, j, 1), { part: Part.lidTop, flip: true, uv: (i, j) => [i / nls, j / nlt], local: lidLocal });
  b.grid(nls, nlt, (i, j) => lidPoint(i, j, -1), { part: Part.lidUnder, uv: (i, j) => [i / nls, j / nlt], local: lidLocal });

  // ---- spur behind the hinge
  if (shape.spur > 0) {
    const dir = norm([0, 0.45, -1]);
    const sl = shape.spur * H * smoothstep(0.02, 0.35, pose.grow), sr = Math.max(0.00005, sl * 0.12);
    const side: Vec3 = [1, 0, 0];
    const other = norm(cross(dir, side));
    const base = addScaled(hinge, dir, -sr * 0.5);
    b.grid(6, 3, (i, j) => {
      const t = j / 3, ang = (i / 6) * TAU;
      const r = sr * (1 - t) * (1 - t * 0.3) + 0.00005;
      const c = addScaled(base, dir, sl * t);
      return [c[0] + r * (Math.cos(ang) * side[0] + Math.sin(ang) * other[0]), c[1] + r * (Math.cos(ang) * side[1] + Math.sin(ang) * other[1]), c[2] + r * (Math.cos(ang) * side[2] + Math.sin(ang) * other[2])];
    }, { part: Part.lidTop, wrapU: true, flip: true, local: () => [0.5, 1.2, 0] });
  }

  // ---- wings with fringe, down the front
  if (shape.wings > 0.002 && pose.grow > 0.3) {
    const rows = Math.max(8, Math.round(nvTotal * 0.6));
    const va = 0.17, vz = 0.93;
    const wingGrow = smoothstep(0.3, 0.9, pose.grow) * (1 - 0.5 * F.wither);
    for (const sgn of [-1, 1] as const) {
      const th = sgn * 0.34;
      const ridge: Vec3[] = [], edge: Vec3[] = [];
      for (let j = 0; j <= rows; j++) {
        const tv = j / rows;
        const v = mix(va, vz, tv);
        const a = F.ringA(v, th);
        const base = F.surface(th, a, 0.0002);
        const axisP = F.axis(a);
        const out = norm(sub(base, axisP));
        const ww = shape.wings * H * Math.pow(Math.sin(Math.PI * Math.pow(tv, 0.8)), 0.45) * wingGrow;
        // lean the wing a little toward the front midline
        const lean: Vec3 = norm([out[0] - sgn * 0.35, out[1], out[2] + 0.2]);
        ridge.push(base);
        edge.push(addScaled(base, lean, ww));
      }
      const across = 3;
      const wingPt = (i: number, j: number): Vec3 => {
        const p = ridge[j]!, q = edge[j]!, t = i / across;
        return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      };
      const loc = (): Vec3 => [0.5 + sgn * 0.054, 0.5, 0];
      b.grid(across, rows, wingPt, { part: Part.wing, flip: sgn > 0, local: loc });
      b.grid(across, rows, wingPt, { part: Part.wing, flip: sgn < 0, local: loc });
      // fringe filaments
      if (shape.fringe > 0) {
        const teeth = Math.round(rows * 1.5);
        for (let m = 1; m < teeth; m++) {
          const x = (m / teeth) * rows;
          const j = Math.min(rows - 1, Math.floor(x)), f = x - j;
          const p = mix3(edge[j]!, edge[j + 1]!, f), r = mix3(ridge[j]!, ridge[j + 1]!, f);
          const dir = norm(sub(p, r));
          const along = norm(sub(edge[j + 1]!, edge[j]!));
          const wwLocal = Math.hypot(p[0] - r[0], p[1] - r[1], p[2] - r[2]);
          const jit = ((hash2(shape.quirk, m * 7 + (sgn > 0 ? 1 : 0)) % 1000) / 1000 - 0.5) * 0.5;
          const fl = wwLocal * shape.fringe * (0.8 + jit);
          const hw = Math.max(0.00025 * Math.min(1, wwLocal / 0.0015), wwLocal * 0.045);
          const tip = add(addScaled(p, dir, fl), scale(along, fl * (0.15 + jit * 0.5)));
          const nrm = norm(cross(along, dir));
          for (const side of [1, -1]) {
            const a0 = b.vert(addScaled(p, along, -hw), 0, 0, Part.wing, loc());
            const a1 = b.vert(addScaled(p, along, hw), 1, 0, Part.wing, loc());
            const a2 = b.vert(tip, 0.5, 1, Part.wing, loc());
            const n = scale(nrm, side);
            b.setNormal(a0, n);
            b.setNormal(a1, n);
            b.setNormal(a2, n);
            if (side > 0) b.tri(a0, a1, a2);
            else b.tri(a0, a2, a1);
          }
        }
      }
    }
  }

  // ---- place in the world, tag organ and sway
  b.transform(v0, b.nv, frame);
  b.setOrgan(v0, b.nv, organRow);
  b.setSwayRigid(v0, b.nv, frame.o, sway.weight, sway.rigid);

  return {
    hinge: framePoint(frame, hinge),
    mouth: framePoint(frame, F.axis(1)),
    throat: framePoint(frame, F.axis(mix(fluidHi, 1, 0.3))),
  };
}

function mix3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Bounding capsule of the upright body, in the pitcher's local frame (metres). */
export function pitcherCapsule(shape: PitcherShape): { a: Vec3; b: Vec3; r: number; top: number } {
  const F = new PitcherForm(shape, { grow: 1, lidOpen: 1, wither: 0 });
  const r = F.maxRadius();
  const lo = F.axis(0.3), hi = F.axis(1);
  return { a: [lo[0], lo[1], lo[2]], b: [hi[0], hi[1] - r * 0.3, hi[2]], r, top: hi[1] + (shape.neck + F.tiltM) * F.H };
}
