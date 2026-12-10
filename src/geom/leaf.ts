// Leaf blade: a troughed, slightly wavy lamina built round a curved midrib.
// The midrib function is shared with the engine so placement and mesh agree exactly.
import { type Vec3, add, addScaled, clamp01, cross, lerp3, mix, norm, rotateAxis, smoothstep } from '../core/vec';
import { getDetail } from './detail';
import { MeshBuilder, Part } from './mesh';

/** Fixed form of one leaf. Lengths in metres, angles in radians. */
export interface LeafShape {
  length: number;
  width: number;
  /** fraction of the length that is a narrow winged petiole */
  petiole: number;
  /** position of the widest point along the blade, 0..1 */
  widest: number;
  /** total downward arch from base to tip */
  droop: number;
  /** roll about the midrib from base to tip */
  twist: number;
  /** lift of each half of the blade from flat */
  trough: number;
  /** margin wave amplitude as a fraction of the width */
  wave: number;
  waveFreq: number;
  /** width of the clasping base, metres */
  clasp: number;
  /** radius at the tip, where the midrib becomes the tendril */
  tipRadius: number;
  phase: number;
}

/** Where and how the leaf is attached. `dir` is the direction the midrib leaves the stem; `side` is the blade's lateral axis. */
export interface LeafPlacement {
  anchor: Vec3;
  dir: Vec3;
  side: Vec3;
  /** direction of the stem at the node; a young leaf starts folded along it */
  stemDir: Vec3;
}

export interface LeafPose {
  grow: number;
  wither: number;
}

export interface Midrib {
  p: Vec3[];
  d: Vec3[];
  s: Vec3[];
  n: Vec3[];
}

export const LEAF_SEGMENTS = 22;
/** Lateral stations across the blade (-1..1): closer together at the midrib and the margins, where the surface turns. */
const ACROSS_FULL = [-1, -0.9, -0.66, -0.36, -0.1, 0, 0.1, 0.36, 0.66, 0.9, 1];
const ACROSS_LOW = [-1, -0.66, -0.1, 0, 0.1, 0.66, 1];

/** Sample the midrib: positions and a moving frame (direction, lateral, upper-face normal). */
export function leafMidrib(shape: LeafShape, place: LeafPlacement, pose: LeafPose, segments = LEAF_SEGMENTS): Midrib {
  const g = clamp01(pose.grow);
  const e = g * g * (3 - 2 * g);
  // from nothing: a new leaf pushes out of the growing tip, it does not appear part-made
  const L = shape.length * mix(0.003, 1, e);
  const open = smoothstep(0.05, 0.85, g);
  // a young leaf stands along the stem and reclines as it unfurls
  let d = norm(lerp3(place.stemDir, place.dir, mix(0.25, 1, open)));
  let s = norm(cross(cross(d, place.side), d));
  let n = norm(cross(s, d));
  // Which face is up is settled by where the leaf ends up, not by the pose of the moment: otherwise the blade would
  // flip over at some point as it reclines.
  const dF = norm(place.dir);
  const nF = norm(cross(norm(cross(cross(dF, place.side), dF)), dF));
  if (nF[1] < 0 && Math.abs(dF[1]) < 0.98) {
    // keep the upper face up
    n = [-n[0], -n[1], -n[2]];
    s = [-s[0], -s[1], -s[2]];
  }
  const droop = shape.droop * mix(0.15, 1, open);
  const out: Midrib = { p: [], d: [], s: [], n: [] };
  let p: Vec3 = [place.anchor[0], place.anchor[1], place.anchor[2]];
  const ds = L / segments;
  let prevA = 0, prevT = 0;
  for (let k = 0; k <= segments; k++) {
    const t = k / segments;
    const a = droop * Math.pow(t, 1.5);
    const tw = shape.twist * t * open;
    if (k > 0) {
      // bend about the lateral axis (toward the underside), then roll about the midrib
      d = norm(rotateAxis(d, s, prevA - a));
      n = norm(rotateAxis(n, s, prevA - a));
      s = norm(rotateAxis(s, d, tw - prevT));
      n = norm(cross(s, d));
      p = addScaled(p, d, ds);
    }
    prevA = a;
    prevT = tw;
    out.p.push(p);
    out.d.push(d);
    out.s.push(s);
    out.n.push(n);
  }
  return out;
}

/** Half-width of the blade at t along the leaf, metres. */
export function leafHalfWidth(shape: LeafShape, t: number, pose: LeafPose): number {
  const g = clamp01(pose.grow);
  const W = shape.width * 0.5 * mix(0.05, 1, g * g * (3 - 2 * g)) * (1 - 0.35 * pose.wither);
  const pt = shape.petiole;
  const pw = 0.16; // petiole wing as a fraction of the blade width
  let w: number;
  if (t < pt) {
    w = pw;
  } else {
    const u = (t - pt) / (1 - pt);
    const ex = Math.log(0.5) / Math.log(clamp01(shape.widest) || 0.5);
    // the blade narrows gradually into the petiole rather than flaring from it
    const blade = Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, ex))), mix(1.7, 0.72, smoothstep(0, 0.5, u)));
    // an acute tip that runs out along the midrib instead of ending bluntly
    // (a leaf still unfolding has a blunter tip: the point is drawn out only as the blade fills)
    w = pw * (1 - smoothstep(0, 0.6, u)) + blade * (1 - 0.8 * smoothstep(0.25, 0.95, g) * smoothstep(0.66, 1, u));
  }
  // at the stem the wings start from nothing, so the leaf joins by its round midrib rather than as a flat sheet
  const rise = smoothstep(0, 0.1, t);
  const clasp = shape.clasp * 0.22 * (0.3 + 0.7 * g) * Math.sin(Math.PI * Math.min(1, t / 0.2)) * (t < 0.2 ? 1 : 0);
  const emerge = smoothstep(0, 0.12, g);
  return Math.max((W * w + clasp) * rise, shape.tipRadius * 0.4) * mix(0.1, 1, emerge);
}

export interface LeafAnchors {
  /** the sampled midrib the blade was built on */
  midrib: Midrib;
  tip: Vec3;
  tipDir: Vec3;
  tipNormal: Vec3;
}

export function buildLeaf(
  b: MeshBuilder,
  shape: LeafShape,
  place: LeafPlacement,
  pose: LeafPose,
  organRow: number,
  sway: { base: number; tip: number },
  segments = LEAF_SEGMENTS,
): LeafAnchors {
  const m = leafMidrib(shape, place, pose, segments);
  const g = clamp01(pose.grow);
  const open = smoothstep(0.15, 0.95, g);
  const trough = mix(1.38, shape.trough, open) + 0.55 * pose.wither;
  const start = b.nv;
  // seen from afar: every other station along the same midrib, and fewer across
  const low = getDetail() > 0 && segments % 2 === 0;
  const ACROSS = low ? ACROSS_LOW : ACROSS_FULL;
  const step = low ? 2 : 1, nv = segments / step;
  const nu = ACROSS.length - 1;
  // the blade sits a little above the midrib, which shows as a groove on top and a keel beneath
  const groove = 0.0009 + 0.012 * shape.width;
  const hws = new Float64Array(segments + 1);
  for (let j = 0; j <= segments; j++) hws[j] = leafHalfWidth(shape, j / segments, pose);
  b.grid(
    nu,
    nv,
    (i, jj) => {
      const j = jj * step;
      const t = j / segments;
      const sx = ACROSS[i]!;
      const as = Math.abs(sx);
      const hw = hws[j]!;
      const P = m.p[j]!, S = m.s[j]!, N = m.n[j]!;
      // each half lifts by the trough angle; flatter toward the margin
      // a V at the midrib that opens out toward the margin
      const ang = trough * (1.2 - 0.6 * as);
      const lat = hw * as * Math.cos(ang) * Math.sign(sx);
      let up = hw * as * Math.sin(ang);
      const env = Math.sin(Math.PI * Math.min(1, t * 1.15)) * open;
      up += shape.wave * shape.width * env * as * as * Math.sin(shape.waveFreq * 6.2832 * t + shape.phase + (sx > 0 ? 0 : 1.7));
      up += 0.45 * shape.wave * shape.width * env * as * Math.sin(shape.waveFreq * 2.3 * 6.2832 * t + shape.phase * 1.7 + (sx > 0 ? 2.1 : 0));
      up -= pose.wither * hw * 0.25 * as * Math.sin(t * 9 + shape.phase);
      // a tighter ruffle right at the margin, different on the two sides, and a few broad, shallow swellings in the
      // blade itself: no leaf is a smooth developable sheet
      const ph = shape.phase;
      up += 0.55 * shape.wave * shape.width * env * as * as * as * as * Math.sin(shape.waveFreq * 3.7 * 6.2832 * t + ph * 2.9 + (sx > 0 ? 0.6 : 3.3));
      up += 0.016 * shape.width * env * smoothstep(0.05, 0.4, as) * (Math.sin(t * 11 + ph + sx * 2.3) * Math.sin(as * 5 + ph * 1.3 + t * 3) + 0.6 * Math.sin(t * 5.3 - ph * 0.7 + (sx > 0 ? 1.1 : 2.9)));
      up += groove * open * smoothstep(0, 0.1, as) * Math.min(1, hw / (0.2 * shape.width + 1e-6));
      // the margin rolls under slightly
      up -= hw * 0.07 * smoothstep(0.82, 1, as) * open;
      return [P[0] + S[0] * lat + N[0] * up, P[1] + S[1] * lat + N[1] * up, P[2] + S[2] * lat + N[2] * up];
    },
    // local.x carries the half-width, for the shader's wilting and withering curl
    { part: Part.leaf, uv: (i, j) => [(ACROSS[i]! + 1) / 2, (j * step) / segments], local: (_i, j) => [hws[j * step]!, 0, 0] },
  );
  b.setOrgan(start, b.nv, organRow);
  const w = nu + 1;
  for (let j = 0; j <= nv; j++) {
    const t = (j * step) / segments;
    const wgt = mix(sway.base, sway.tip, Math.pow(t, 1.4));
    for (let i = 0; i <= nu; i++) {
      const k = start + j * w + i;
      const sx = Math.abs(ACROSS[i]!);
      b.setSwayFlex(k, wgt * (1 + 0.25 * sx * t));
    }
  }
  // the midline keeps the exact midrib weight so the tendril joins without a gap
  for (let j = 0; j <= nv; j++) b.setSwayFlex(start + j * w + nu / 2, mix(sway.base, sway.tip, Math.pow((j * step) / segments, 1.4)));
  const last = segments;
  return { midrib: m, tip: m.p[last]!, tipDir: m.d[last]!, tipNormal: m.n[last]! };
}

/** Convenience for callers that only need the tip. */
export function leafTip(shape: LeafShape, place: LeafPlacement, pose: LeafPose): LeafAnchors {
  const m = leafMidrib(shape, place, pose);
  const k = m.p.length - 1;
  return { midrib: m, tip: add(m.p[k]!, [0, 0, 0]), tipDir: m.d[k]!, tipNormal: m.n[k]! };
}
