// Turns engine state at a given time into mesh data, organ by organ.
// Pure TypeScript: the same code can feed three.js or another engine.
import { type Frame, type Vec3, clamp01, cross, dist, mix, norm, scale, smoothstep, sub } from '../core/vec';
import { getDetail } from '../geom/detail';
import { buildFlowerSpike } from '../geom/flower';
import { buildLeaf, leafMidrib } from '../geom/leaf';
import { encodeFlowerLook, encodeLeafLook, encodePitcherLook, encodeStemLook, LOOK_ROW_FLOATS } from '../geom/look';
import { MeshBuilder, Part } from '../geom/mesh';
import { type PitcherAnchors, PitcherForm, buildPitcher, fluidRange } from '../geom/pitcher';
import { buildTube, smoothPath } from '../geom/tube';
import { axisTip, flowerPose, leafPose, leafSenescence, pitcherFluid, pitcherPose, leafFade, pitcherEnd, pitcherSenescence, pitcherYouth, tendrilGrow } from '../engine/timeline';
import type { Axis, FlowerOrgan, LeafOrgan, PlantState } from '../engine/types';
import type { SwayRoom } from '../engine/grow';

/** Sway weight of the stem at a point: low near the soil, a little more up the vine. */
export function stemSway(pos: Vec3): number {
  const h = Math.max(0, pos[1]);
  return 0.12 * Math.pow(h / 0.3, 1.2) + (h > 0.05 ? 0.05 : 0);
}

const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** Where a leaf unit's parts are right now (world space). */
export interface LeafUnitAnchors {
  leafTip: Vec3;
  pitcherBase: Vec3 | null;
  pitcher: PitcherAnchors | null;
}

/** Current placement of a pitcher: its final frame, shifted while the tendril is still extending. */
export function pitcherFrameAt(leaf: LeafOrgan, t: number): { frame: Frame; tip: Vec3; tg: number } | null {
  const td = leaf.tendril;
  if (!td) return null;
  const lp = leafPose(leaf, t);
  const m = leafMidrib(leaf.shape, { anchor: leaf.anchor, dir: leaf.dir, side: leaf.side, stemDir: leaf.stemDir }, lp);
  const tip = m.p[m.p.length - 1]!;
  const tg = tendrilGrow(leaf, t);
  const T = td.pts[0]!, B = td.pts[td.pts.length - 1]!;
  const o: Vec3 = [tip[0] + (B[0] - T[0]) * tg, tip[1] + (B[1] - T[1]) * tg, tip[2] + (B[2] - T[2]) * tg];
  const p = td.pitcher;
  const frame: Frame = p ? { o, x: p.frame.x, y: p.frame.y, z: p.frame.z } : { o, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  return { frame, tip, tg };
}

/** Leaf blade (sheet) with its tendril and pitcher (solid). */
/**
 * Re-trace a polyline, in place, as a curve that never bends tighter than `rMin`: start at the first point heading
 * along `dir0`, and steer toward the original course a short way ahead, turning no faster than the radius allows.
 * The ends stay where they were.
 */
function relaxBends(path: Vec3[], dir0: Vec3, rMin: number, endPull = 1): void {
  const n = path.length;
  if (n < 3) return;
  const cum: number[] = [0];
  for (let k = 1; k < n; k++) cum.push(cum[k - 1]! + dist(path[k - 1]!, path[k]!));
  const L = cum[n - 1]!;
  if (L < 1e-6) return;
  const src = path.map((q) => q.slice() as Vec3);
  let seg = 0;
  const at = (sArc: number): Vec3 => {
    const sc = Math.min(sArc, L);
    while (seg < n - 2 && cum[seg + 1]! < sc) seg++;
    const f = clamp01((sc - cum[seg]!) / Math.max(1e-9, cum[seg + 1]! - cum[seg]!));
    const A = src[seg]!, B = src[seg + 1]!;
    return [mix(A[0], B[0], f), mix(A[1], B[1], f), mix(A[2], B[2], f)];
  };
  const ds = L / (n - 1), look = rMin, maxAng = ds / rMin;
  let h = norm(dir0);
  let P = src[0]!.slice() as Vec3;
  for (let k = 1; k < n; k++) {
    const T = at(k * ds + look);
    let want: Vec3 = sub(T, P);
    const wl = Math.hypot(want[0], want[1], want[2]);
    if (wl > 1e-9) {
      want = [want[0] / wl, want[1] / wl, want[2] / wl];
      const c = Math.max(-1, Math.min(1, h[0] * want[0] + h[1] * want[1] + h[2] * want[2]));
      const ang = Math.acos(c);
      if (ang > 1e-5) {
        // component of the wanted heading square to the current one; straight back has none, so pick the downward side
        let side: Vec3 = [want[0] - h[0] * c, want[1] - h[1] * c, want[2] - h[2] * c];
        if (Math.hypot(side[0], side[1], side[2]) < 1e-4) side = [-h[0] * h[1], 1 - h[1] * h[1] - 1, -h[2] * h[1]];
        side = norm(side);
        const turn = Math.min(ang, maxAng);
        h = norm([h[0] * Math.cos(turn) + side[0] * Math.sin(turn), h[1] * Math.cos(turn) + side[1] * Math.sin(turn), h[2] * Math.cos(turn) + side[2] * Math.sin(turn)]);
      }
    }
    P = [P[0] + h[0] * ds, P[1] + h[1] * ds, P[2] + h[2] * ds];
    path[k] = P;
  }
  // bring the end back to where it belongs, spreading the difference smoothly along the length
  // (a tendril that has only just started is too short to reach round to its planned end; it is left to run free)
  if (endPull <= 0) return;
  const E = src[n - 1]!, miss = scale(sub(E, path[n - 1]!), endPull);
  for (let k = 1; k < n; k++) {
    const u = k / (n - 1), w = u * u * (3 - 2 * u);
    const q = path[k]!;
    path[k] = [q[0] + miss[0] * w, q[1] + miss[1] * w, q[2] + miss[2] * w];
  }
}

/** Sway weight at which an organ's swing just uses up the free space round it (wind at its strongest setting). */
const roomWeight = (room: number): number => Math.max(0, room - 0.0008) / 0.0056;

export function buildLeafUnit(solid: MeshBuilder, sheet: MeshBuilder, leaf: LeafOrgan, t: number, room?: SwayRoom): LeafUnitAnchors {
  const lp = leafPose(leaf, t);
  const low = getDetail() > 0;
  // The stem is slim at its tip and fills out over its first days; the leaf rides on its surface as it does, so a new
  // leaf sits on the young stem instead of standing off where the surface will be later.
  const nodeR0 = leaf.shape.clasp / 2.6;
  const slim = 1 - mix(0.55, 1, clamp01((t - leaf.bornAt) / 8));
  const radial = cross(leaf.side, leaf.stemDir);
  const anchor: Vec3 = [leaf.anchor[0] - radial[0] * nodeR0 * 0.7 * slim, leaf.anchor[1] - radial[1] * nodeR0 * 0.7 * slim, leaf.anchor[2] - radial[2] * nodeR0 * 0.7 * slim];
  const base = stemSway(leaf.anchor);
  // a leaf with something solid close by moves only as far as the gap allows; it never stops altogether
  const freeTipW = base + 0.5 + 2.2 * (leaf.shape.length / 0.2) * mix(0.3, 1, lp.grow);
  const tipW = room ? Math.max(base + 0.12, Math.min(freeTipW, roomWeight(room.leaf))) : freeTipW;
  const sheet0 = sheet.nv;
  const a = buildLeaf(sheet, leaf.shape, { anchor, dir: leaf.dir, side: leaf.side, stemDir: leaf.stemDir }, lp, leaf.row, { base, tip: tipW });
  sheet.setAnchor(sheet0, sheet.nv, leaf.anchor);
  const td = leaf.tendril;
  const out: LeafUnitAnchors = { leafTip: a.tip, pitcherBase: null, pitcher: null };
  const tg = td ? tendrilGrow(leaf, t) : 0;
  const p = td?.pitcher ?? null;
  const resting = !!p && !p.upper;

  // The midrib is one solid, tapering strand: it leaves the stem as a round petiole, runs under the blade as its keel,
  // and carries on past the tip as the tendril. Building it as a single tube is what makes those joints seamless.
  // the pitcher is only drawn once it starts to form; until then the tendril ends in a closed, tapered tip
  // a dead pitcher sags, then lets go of the tendril, drops and is gone before the leaf is shed
  const end = p ? pitcherEnd(p, leaf, t) : { droop: 0, fall: 0 };
  const drawPitcher = !!p && t >= p.startAt - 0.5 && end.fall < 1;
  const taper = !p ? 1 : clamp01((p.startAt - 0.5 - t) / 4);
  const mid = a.midrib;
  const segs = mid.p.length - 1;
  // the strand thickens from a thread as the leaf emerges
  const gs = mix(0.3, 1, lp.grow) * mix(0.12, 1, smoothstep(0, 0.12, lp.grow));
  const rs = mix(0.55, 1, tg);
  // no jump in thickness at the leaf tip when the tendril starts
  // (and in a leaf still unfolding the strand is finer yet toward the tip, or it would outrun the narrow young blade
  // and stand out of it as a spike)
  const fine = mix(0.45, 1, smoothstep(0.2, 0.8, lp.grow));
  const rTip = td ? td.r0 * mix(Math.min(gs, 0.62) * fine, rs, smoothstep(0, 0.2, tg)) : leaf.shape.tipRadius * gs * fine;
  // radius of the stem at this node (the leaf's clasp width was derived from it): the strand is never thicker than the stem it grows from
  const nodeR = leaf.shape.clasp / 2.6;
  const rBase = Math.max(rTip, Math.min(0.0029, leaf.shape.width * 0.04, nodeR * 0.48) * gs);
  const pts: Vec3[] = [], radii: number[] = [], sway: number[] = [], tint: number[] = [];
  for (let k = 0; k <= segs; k++) {
    const u = k / segs;
    // thickest where it joins the stem, with a short flare into the node
    const r = mix(rBase, rTip, Math.pow(u, 0.8)) * (1 + 0.55 * (1 - smoothstep(0, 0.08, u)));
    // it hangs beneath the blade, coming back to the centre line at the tip
    const drop = r * 0.8 * (1 - smoothstep(0.75, 1, u));
    const P = mid.p[k]!, N = mid.n[k]!;
    pts.push([P[0] - N[0] * drop, P[1] - N[1] * drop, P[2] - N[2] * drop]);
    radii.push(r);
    sway.push(mix(base, tipW, Math.pow(u, 1.4)));
    tint.push(0.3 * u * u);
  }
  {
    // The leaf is anchored just under the stem's surface. Run the strand back to the stem's core and close it there,
    // so its end is always buried however thin the stem is.
    const P0 = pts[0]!, d0 = mid.d[0]!, r0 = Math.min(radii[0]!, nodeR * 0.55);
    const root = mix(0.03, 1, smoothstep(0, 0.1, lp.grow));
    for (const [back0, r] of [[0.8, r0], [1.3, r0 * 0.05]] as const) {
      const back = back0 * root;
      pts.unshift([P0[0] - d0[0] * nodeR * back, P0[1] - d0[1] * nodeR * back, P0[2] - d0[2] * nodeR * back]);
      radii.unshift(r);
      sway.unshift(sway[0]!);
      tint.unshift(0);
    }
  }
  let B: Vec3 | null = null;
  if (td) {
    const T = td.pts[0]!;
    // The tendril is there from the day the leaf is: until it starts to lengthen it is only the leaf's fine point,
    // a couple of midrib-widths long, so nothing is added or swapped when it sets off.
    let full = 0;
    for (let i = 1; i < td.pts.length; i++) full += dist(td.pts[i - 1]!, td.pts[i]!);
    // (before it lengthens that point is a blunt, rounded nub no longer than it is thick, not a needle)
    const bud = 1 - smoothstep(0, 0.07, tg);
    const sc = Math.max(tg, (mix(2.2, 1.1, bud) * rTip) / Math.max(1e-6, full));
    const ctrl: Vec3[] = td.pts.map((q) => [a.tip[0] + (q[0] - T[0]) * sc, a.tip[1] + (q[1] - T[1]) * sc, a.tip[2] + (q[2] - T[2]) * sc]);
    const path = smoothPath(ctrl, td.coiled ? 2 : 3);
    const n = path.length;
    // A young tendril is not a miniature of its final course (its coils would bunch into knots): it grows out as a
    // smooth curve from the leaf tip and settles into its loops and coils as it nears full length.
    const settle = smoothstep(0.35, 0.97, tg);
    if (settle < 1) {
      const S = path[0]!, E = path[n - 1]!;
      const reach = dist(S, E) * 0.45;
      const C: Vec3 = [S[0] + a.tipDir[0] * reach, S[1] + a.tipDir[1] * reach, S[2] + a.tipDir[2] * reach];
      for (let k = 1; k < n - 1; k++) {
        const u = k / (n - 1), v = 1 - u;
        const o = path[k]!;
        for (let i = 0; i < 3; i++) o[i] = mix(v * v * S[i]! + 2 * v * u * C[i]! + u * u * E[i]!, o[i]!, settle);
      }
    }
    // however the course was laid out, a tendril cannot fold on itself: ease any bend tighter than a few times its
    // own thickness, starting with the turn it makes as it leaves the leaf tip
    // while it is short it carries straight on from the leaf tip, and only later arcs over toward where it is going
    relaxBends(path, a.tipDir, 3.2 * Math.max(td.r0, td.r1) * rs * mix(4, 1, smoothstep(0.08, 0.5, tg)), smoothstep(0.15, 0.6, tg));
    const align = 1 - taper;
    if (p && n > 6 && align > 0) {
      // Arrive along the pitcher's own axis, so the tendril flows into its base instead of meeting it at an angle.
      const t0 = new PitcherForm(p.shape, { grow: 1, lidOpen: 1, wither: 0 }).tangent(0);
      const f = p.frame;
      const dB = norm([f.x[0] * t0[0] + f.y[0] * t0[1] + f.z[0] * t0[2], f.x[1] * t0[0] + f.y[1] * t0[1] + f.z[1] * t0[2], f.x[2] * t0[0] + f.y[2] * t0[1] + f.z[2] * t0[2]]);
      const m = Math.min(5, n - 3);
      const Q = path[n - 1 - m]!, Qp = path[n - 2 - m]!, E = path[n - 1]!;
      const dQ = norm(sub(Q, Qp));
      const len = dist(Q, E);
      for (let s = 1; s < m; s++) {
        const u = s / m, u2 = u * u, u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
        const q: Vec3 = [0, 0, 0];
        for (let i = 0; i < 3; i++) q[i] = h00 * Q[i]! + h10 * len * dQ[i]! + h01 * E[i]! + h11 * len * dB[i]!;
        const o = path[n - 1 - m + s]!;
        // eased in over the days before the pitcher appears, so the bare tip keeps its natural line
        path[n - 1 - m + s] = [mix(o[0], q[0], align), mix(o[1], q[1], align), mix(o[2], q[2], align)];
      }
      // the last step runs exactly along that axis, so the tube's end ring and the pitcher's first ring lie in one plane
      const step = (len / m) * 0.7;
      const w = smoothstep(0.6, 1, align);
      if (w > 0) {
        const o = path[n - 2]!;
        path[n - 2] = [mix(o[0], E[0] - dB[0] * step, w), mix(o[1], E[1] - dB[1] * step, w), mix(o[2], E[2] - dB[2] * step, w)];
      }
    }
    // sway: from the leaf tip's weight toward the pitcher's. A coil gripping a bar barely moves.
    const freeEndW = !p ? tipW + 0.8 : resting ? 0.06 : td.coiled ? 0.35 : freeTipW + 0.7;
    const endW = room && p && !resting ? Math.max(0.1, Math.min(freeEndW, roomWeight(room.pitcher))) : freeEndW;
    const coilGrip = td.coiled && !!p;
    // A new tendril is the leaf's drawn-out point: it starts as a fine tip and thickens as it lengthens, and is never
    // stouter than its length allows.
    let tl = 0;
    for (let k = 1; k < n; k++) tl += dist(path[k - 1]!, path[k]!);
    const young = 1 - smoothstep(0.04, 0.4, tg);
    const slim = Math.min(1, tl / (rTip * 14));
    for (let k = 1; k < n; k++) {
      const u = k / (n - 1);
      pts.push(path[k]!);
      // slender for most of its length, swelling into the base of the pitcher
      const full = mix(td.r0, td.r1, p ? smoothstep(0.55, 1, u) * mix(0.25, 1, settle) : u) * rs * (1 - 0.62 * taper * smoothstep(0.78, 1, u));
      radii.push(mix(rTip, full, smoothstep(0, 0.15, u)) * mix(1 - 0.8 * young * u, Math.sqrt(Math.max(0.08, 1 - u * u)), bud) * mix(1, slim, u));
      const w = mix(tipW, endW, u * u * (3 - 2 * u));
      sway.push(coilGrip ? w * (1 - 0.85 * Math.pow(Math.sin(Math.PI * u), 2)) : w);
      tint.push(mix(0.3, 1, smoothstep(0, 0.3, u)));
    }
    B = path[n - 1]!;
    out.pitcherBase = B;
  }
  // The rounded tip stays while the bud grows out through it, drawing back into the bud's base as it does, so the
  // bud emerges from the tip instead of replacing it.
  const budGrow = p && drawPitcher ? pitcherPose(p, t).grow : 0;
  const solid0 = solid.nv;
  buildTube(solid, pts, radii, { part: Part.tendril, sides: low ? 4 : 6, organRow: leaf.row, localX: (k) => tint[k]!, sway: (k) => sway[k]!, ref: leaf.side, cap: !drawPitcher || !B || budGrow < 0.5 || end.fall > 0, capLength: 1 - smoothstep(0.01, 0.1, budGrow) });
  // the blade, its midrib and its tendril all carry the point where the leaf joins the stem
  solid.setAnchor(solid0, solid.nv, leaf.anchor);
  if (!td || !B) return out;
  const endW = sway[sway.length - 1]!;
  // whatever the tendril's radius is where it ends right now, the pitcher starts from exactly that
  const endR = radii[radii.length - 1]!;
  if (p && drawPitcher) {
    const pose = pitcherPose(p, t);
    const big = p.shape.height > 0.085;
    // sagging tips it forward about its base; falling carries it down and tumbles it further
    const th = (resting ? 0.35 : 0.85) * end.droop + 1.3 * end.fall;
    const cs = Math.cos(th), sn = Math.sin(th);
    const fy = p.frame.y, fz = p.frame.z;
    const drop = (resting ? 0.04 : 0.3) * end.fall * end.fall;
    const frame: Frame = {
      o: [B[0], B[1] - drop, B[2]],
      x: p.frame.x,
      y: [fy[0] * cs + fz[0] * sn, fy[1] * cs + fz[1] * sn, fy[2] * cs + fz[2] * sn],
      z: [fz[0] * cs - fy[0] * sn, fz[1] * cs - fy[1] * sn, fz[2] * cs - fy[2] * sn],
    };
    out.pitcher = buildPitcher(solid, endR === p.shape.baseRadius ? p.shape : { ...p.shape, baseRadius: endR }, pose, frame, low ? (pose.grow < 0.22 ? { radial: 12, rings: 9 } : big ? { radial: 22, rings: 15 } : { radial: 18, rings: 13 }) : pose.grow < 0.22 ? { radial: 20, rings: 14 } : big ? { radial: 40, rings: 26 } : { radial: 32, rings: 21 }, p.row, { weight: endW, rigid: resting ? 1.5 : 7 * (room ? clamp01(Math.max(0.15, room.pitcher / 0.012)) : 1) });
  }
  return out;
}

/** Points of an axis up to its growing tip at time t. Each span depends only on nodes that already existed when it was laid down. */
/** Stations along a long internode: closer together near the nodes so their swelling is resolved. */
const SPAN_U = [0.09, 0.3, 0.5, 0.7, 0.91, 1];
const SPAN_NODE = [0.5, 0, 0, 0, 0.5, 1];

/**
 * Points of an axis up to its growing tip at time t. Each span depends only on nodes that already existed when it was laid down.
 * `node` is 1 at a leaf node and 0 along the internode.
 */
export function axisPath(axis: Axis, t: number): { pts: Vec3[]; radii: number[]; born: number[]; node: number[] } | null {
  const tip = axisTip(axis, t);
  if (tip < 0) return null;
  const nodes = axis.nodes;
  const pts: Vec3[] = [], radii: number[] = [], born: number[] = [], node: number[] = [];
  const kMax = Math.min(nodes.length - 1, Math.floor(tip));
  const frac = tip - kMax;
  const push = (p: Vec3, r: number, b: number, nd: number): void => {
    pts.push(p);
    radii.push(r);
    born.push(b);
    node.push(nd);
  };
  push(nodes[0]!.pos, nodes[0]!.radius, nodes[0]!.bornAt, 0.3);
  const spans = frac > 1e-4 && kMax + 1 < nodes.length ? kMax + 1 : kMax;
  for (let k = 0; k < spans; k++) {
    const a = nodes[k]!, b = nodes[k + 1]!;
    const L = dist(a.pos, b.pos);
    const d1 = norm(sub(b.pos, a.pos));
    const d0 = k > 0 ? norm(sub(a.pos, nodes[k - 1]!.pos)) : d1;
    const long = L > 0.02;
    const us = long ? SPAN_U : [1];
    const uEnd = k < kMax ? 1 : frac;
    for (let s = 0; s < us.length; s++) {
      const u = Math.min(uEnd, us[s]!);
      // cubic Hermite with one-sided tangents (known as soon as the span exists)
      const u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      const p: Vec3 = [0, 0, 0];
      for (let i = 0; i < 3; i++) p[i] = h00 * a.pos[i]! + h10 * L * d0[i]! + h01 * b.pos[i]! + h11 * L * d1[i]!;
      // a node's swelling and ring come in over the days after the tip has passed, not the instant it arrives
      const bornHere = mix(a.bornAt, b.bornAt, u);
      const nd = (u < us[s]! ? 0 : long ? SPAN_NODE[s]! : 0.3) * smoothstep(0, 2.5, t - bornHere);
      push(p, mix(a.radius, b.radius, u) * (long ? 1 + 0.2 * nd : 1), bornHere, nd);
      if (u >= uEnd) break;
    }
  }
  return { pts, radii, born, node };
}

export function buildAxis(solid: MeshBuilder, axis: Axis, t: number): void {
  const path = axisPath(axis, t);
  if (!path) return;
  let { pts, radii, born, node } = path;
  if (pts.length < 2) {
    // a seedling that has not grown a span yet: a tiny stub so the first leaf has a stem
    const p0 = pts[0]!;
    pts = [[p0[0], p0[1] - 0.004, p0[2]], p0];
    radii = [radii[0]!, radii[0]!];
    born = [born[0]!, born[0]!];
    node = [0, 0];
  }
  const n = pts.length;
  // young tissue near the tip is slimmer
  const rr = radii.map((r, k) => r * mix(0.55, 1, clamp01((t - born[k]!) / 8)));
  buildTube(solid, pts, rr, { part: Part.stem, sides: getDetail() > 0 ? 6 : 10, organRow: axis.row, vPerMetre: 1, localX: (k) => born[k]!, localY: (k) => node[k]!, sway: (k) => stemSway(pts[k]!), cap: true });
  void n;
}

export function buildFlower(solid: MeshBuilder, sheet: MeshBuilder, axis: Axis, f: FlowerOrgan, t: number): void {
  const pose = flowerPose(f, t);
  if (!pose.visible) return;
  const node = axis.nodes[f.node]!;
  buildFlowerSpike(solid, sheet, { base: node.pos, dir: f.dir, length: f.length, count: f.count, seed: f.seed }, pose, f.row, stemSway(node.pos));
}

/** Write look rows for every organ visible at time t. */
export function writeLooks(st: PlantState, t: number, setRow: (row: number, floats: Float32Array) => void, themeOf?: (pitcherId: number) => number, humidity = st.care.mist): void {
  const buf = new Float32Array(LOOK_ROW_FLOATS);
  const tc = st.genome.tendrilColor;
  for (const axis of st.axes) {
    setRow(axis.row, encodeStemLook(st.genome.stemLook, 0, buf));
    for (const n of axis.nodes) {
      const leaf = n.leaf;
      if (!leaf || t < leaf.bornAt || t >= leaf.shedAt) continue;
      const sen = leafSenescence(leaf, t);
      encodeLeafLook(leaf.look, sen, buf);
      // past 1, the same float fades the organ out (see the shader)
      buf[20] = sen + leafFade(leaf, t);
      buf[22] = 1 - clamp01((t - leaf.bornAt) / 22);
      // the tendril shares the leaf's row; its colour sits in texel 4
      buf[16] = lin(tc[0]);
      buf[17] = lin(tc[1]);
      buf[18] = lin(tc[2]);
      setRow(leaf.row, buf);
      const p = leaf.tendril?.pitcher;
      if (p) {
        const psen = pitcherSenescence(p, t);
        encodePitcherLook(p.look, p.shape, psen, buf, themeOf ? themeOf(p.id) : p.look.theme ?? 0);
        // one float carries both ends of a pitcher's life: positive is senescence, negative is youth
        if (psen <= 0) buf[20] = -pitcherYouth(p, t);
        else buf[20] = psen + pitcherEnd(p, leaf, t).fall;
        // the tendril's colour, so the base of the pitcher can grade into it
        buf[29] = lin(tc[0]);
        buf[30] = lin(tc[1]);
        buf[31] = lin(tc[2]);
        // the fluid: how high it stands, the insect in it, the range it moves over (so the wall below the surface
        // can be shaded as fluid), and how cloudy it has become
        const fl = pitcherFluid(p, t, humidity), range = fluidRange(p.shape);
        buf[32] = fl.level;
        buf[33] = fl.prey;
        buf[34] = range[0];
        buf[35] = range[1];
        buf[36] = fl.murk;
        setRow(p.row, buf);
      }
    }
    for (const f of axis.flowers) {
      const pose = flowerPose(f, t);
      if (pose.visible) setRow(f.row, encodeFlowerLook(st.genome.flowerLook, pose.fade, buf));
    }
  }
}

/** Build the whole plant at time t into two builders (used by tests, the lab and exports). */
export function buildPlant(st: PlantState, t: number, solid: MeshBuilder, sheet: MeshBuilder): void {
  for (const axis of st.axes) {
    if (t < axis.bornAt) continue;
    buildAxis(solid, axis, t);
    for (const n of axis.nodes) {
      const leaf = n.leaf;
      if (leaf && t >= leaf.bornAt && t < leaf.shedAt) buildLeafUnit(solid, sheet, leaf, t);
    }
    for (const f of axis.flowers) buildFlower(solid, sheet, axis, f, t);
  }
}
