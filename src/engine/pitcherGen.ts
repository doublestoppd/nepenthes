// Generates the fixed identity of a pitcher (shape and look) from random numbers.
import { hsl, mixRgb, scaleRgb } from '../core/color';
import type { Rng } from '../core/rng';
import { clamp } from '../core/vec';
import { type PatternKind, type PitcherLook, type RGB, PATTERNS } from '../geom/look';
import { type LidShape, type PitcherFamily, type PitcherShape, FAMILY_PROFILES, LID_SHAPES } from '../geom/pitcher';

/** Plant-wide colour scheme. Individual pitchers vary around it. */
export interface Palette {
  body: RGB;
  bodyAlt: RGB;
  mark: RGB;
  peristome: RGB;
  periStripe: RGB;
  interior: RGB;
  lid: RGB;
  leaf: RGB;
  leafUnder: RGB;
  midrib: RGB;
  stem: RGB;
  wood: RGB;
  tendril: RGB;
  flower: RGB;
}

/** Plant-wide pitcher tendencies. */
export interface PitcherTraits {
  lowerFamily: PitcherFamily;
  upperFamily: PitcherFamily;
  pattern: PatternKind;
  altPattern: PatternKind;
  lid: LidShape;
  periWidth: number;
  periFlare: number;
  periStripeAmt: number;
  mouthTilt: number;
  neck: number;
  ribs: number;
  wings: number;
  gloss: number;
  cells: number;
  density: number;
}

export function makePalette(rng: Rng): Palette {
  // body ground colour: greens and yellows are commonest, then reds and creams
  const scheme = rng.weighted(['green', 'yellow', 'red', 'cream', 'dark', 'pink'] as const, [3, 2, 2.2, 1.2, 1, 1]);
  let body: RGB, bodyAlt: RGB, mark: RGB;
  const leafHue = rng.range(0.27, 0.35);
  switch (scheme) {
    case 'green':
      body = hsl(rng.range(0.2, 0.27), rng.range(0.5, 0.72), rng.range(0.36, 0.48));
      bodyAlt = hsl(rng.range(0.14, 0.2), 0.6, 0.5);
      mark = hsl(rng.range(0.94, 1.02), rng.range(0.55, 0.8), rng.range(0.16, 0.3));
      break;
    case 'yellow':
      body = hsl(rng.range(0.13, 0.18), rng.range(0.6, 0.8), rng.range(0.45, 0.56));
      bodyAlt = hsl(rng.range(0.2, 0.25), 0.55, 0.45);
      mark = hsl(rng.range(0.96, 1.04), rng.range(0.6, 0.85), rng.range(0.2, 0.34));
      break;
    case 'red':
      body = hsl(rng.range(0.97, 1.03), rng.range(0.55, 0.78), rng.range(0.26, 0.38));
      bodyAlt = hsl(rng.range(0.03, 0.08), 0.6, 0.42);
      mark = hsl(rng.range(0.9, 0.98), rng.range(0.5, 0.7), rng.range(0.08, 0.16));
      break;
    case 'cream':
      body = hsl(rng.range(0.1, 0.17), rng.range(0.35, 0.6), rng.range(0.62, 0.74));
      bodyAlt = hsl(rng.range(0.2, 0.26), 0.4, 0.55);
      mark = hsl(rng.range(0.92, 1.0), rng.range(0.55, 0.8), rng.range(0.24, 0.38));
      break;
    case 'dark':
      body = hsl(rng.range(0.9, 0.99), rng.range(0.35, 0.55), rng.range(0.1, 0.17));
      bodyAlt = hsl(rng.range(0.95, 1.02), 0.5, 0.25);
      mark = hsl(rng.range(0.1, 0.2), rng.range(0.5, 0.7), rng.range(0.45, 0.6));
      break;
    default:
      body = hsl(rng.range(0.93, 0.99), rng.range(0.45, 0.65), rng.range(0.55, 0.68));
      bodyAlt = hsl(rng.range(0.12, 0.2), 0.5, 0.62);
      mark = hsl(rng.range(0.92, 0.99), rng.range(0.6, 0.8), rng.range(0.22, 0.34));
  }
  const periKind = rng.weighted(['body', 'red', 'yellow', 'dark', 'green'] as const, [1.5, 2.2, 1.6, 1.2, 1.2]);
  const peristome: RGB =
    periKind === 'body' ? scaleRgb(body, 0.9)
    : periKind === 'red' ? hsl(rng.range(0.97, 1.03), 0.75, rng.range(0.3, 0.42))
    : periKind === 'yellow' ? hsl(rng.range(0.12, 0.17), 0.8, 0.52)
    : periKind === 'dark' ? hsl(rng.range(0.9, 0.98), 0.5, 0.13)
    : hsl(rng.range(0.2, 0.27), 0.65, 0.42);
  const periStripe: RGB = periKind === 'dark' || periKind === 'red' ? hsl(rng.range(0.11, 0.17), 0.75, 0.55) : hsl(rng.range(0.95, 1.02), 0.7, rng.range(0.18, 0.3));
  const interior: RGB = rng.chance(0.6) ? hsl(rng.range(0.14, 0.24), rng.range(0.4, 0.7), rng.range(0.55, 0.72)) : mixRgb(body, [0.9, 0.85, 0.6], 0.55);
  const leaf = hsl(leafHue, rng.range(0.55, 0.75), rng.range(0.2, 0.28));
  return {
    body,
    bodyAlt,
    mark,
    peristome,
    periStripe,
    interior,
    lid: mixRgb(body, bodyAlt, rng.range(0, 0.5)),
    leaf,
    leafUnder: mixRgb(hsl(leafHue - 0.02, 0.45, 0.36), rng.chance(0.25) ? hsl(0.98, 0.45, 0.35) : leaf, 0.35),
    midrib: rng.chance(0.3) ? hsl(rng.range(0.97, 1.03), 0.55, 0.42) : hsl(leafHue - 0.06, 0.6, 0.58),
    stem: hsl(leafHue - 0.03, 0.5, 0.33),
    wood: hsl(rng.range(0.06, 0.1), rng.range(0.3, 0.45), rng.range(0.22, 0.3)),
    tendril: rng.chance(0.4) ? hsl(rng.range(0.98, 1.04), 0.5, 0.36) : hsl(leafHue - 0.04, 0.55, 0.4),
    flower: hsl(rng.range(0.98, 1.06), rng.range(0.5, 0.7), rng.range(0.25, 0.4)),
  };
}

export function makePitcherTraits(rng: Rng): PitcherTraits {
  const lowerFamily = rng.weighted(['squat', 'tubular', 'waisted', 'goblet'] as const, [3, 1.5, 1.5, 0.8]);
  const upperFamily = rng.weighted(['funnel', 'trumpet', 'tubular', 'waisted', 'goblet'] as const, [3, 2, 1.5, 1.2, 0.8]);
  const pattern = rng.weighted(PATTERNS, [1.2, 2.2, 1.6, 1, 1.2, 1, 0.9, 1.4, 0.8]);
  const altPattern = rng.chance(0.5) ? pattern : rng.weighted(PATTERNS, [2, 1.5, 1, 0.5, 0.8, 0.6, 0.6, 1.6, 0.5]);
  return {
    lowerFamily,
    upperFamily,
    pattern,
    altPattern,
    lid: rng.weighted(LID_SHAPES, [3, 1.6, 1.2, 1.2]),
    periWidth: rng.range(0.03, 0.085),
    periFlare: rng.range(0.1, 0.7),
    periStripeAmt: rng.chance(0.55) ? rng.range(0.5, 1) : 0,
    mouthTilt: rng.range(0.25, 0.6),
    neck: rng.range(0.03, 0.12),
    ribs: 2 * Math.round(rng.range(22, 46)),
    wings: rng.range(0.03, 0.065),
    gloss: rng.range(0.45, 0.95),
    cells: Math.round(rng.range(5, 12)),
    density: rng.range(0.25, 0.85),
  };
}

const jitterRgb = (rng: Rng, c: RGB, amt: number): RGB => [clamp(c[0] + rng.range(-amt, amt), 0, 1), clamp(c[1] + rng.range(-amt, amt), 0, 1), clamp(c[2] + rng.range(-amt, amt), 0, 1)];

export interface PitcherGenOpts {
  upper: boolean;
  /** 0 = pure lower form, 1 = pure upper form (intermediates in between) */
  upperness: number;
  height: number;
  tendrilRadius: number;
  family?: PitcherFamily;
  pattern?: PatternKind;
  lid?: LidShape;
}

export function makePitcherShape(rng: Rng, tr: PitcherTraits, o: PitcherGenOpts): PitcherShape {
  const family = o.family ?? (o.upper ? tr.upperFamily : tr.lowerFamily);
  const base = FAMILY_PROFILES[family];
  const fat = rng.range(0.9, 1.12);
  const profile = base.map((r, i) => r * fat * (1 + 0.06 * Math.sin(i * 1.7 + rng.range(0, 6.28))));
  const squat = family === 'squat';
  const u = o.upperness;
  return {
    family,
    height: o.height,
    profile,
    bendAngle: o.upper ? rng.range(1.7, 2.25) : rng.range(1.5, 1.95),
    hip: o.upper ? -1 : 1,
    mouthTilt: clamp(tr.mouthTilt * (squat ? 0.55 : family === 'trumpet' || family === 'goblet' ? 0.6 : family === 'funnel' ? 0.8 : 1) + rng.range(-0.06, 0.06), 0.1, 0.7),
    neck: tr.neck * (squat ? 0.5 : 1) * rng.range(0.8, 1.25),
    periWidth: tr.periWidth * (squat ? 0.8 : 1) * (family === 'trumpet' ? 0.6 : 1) * rng.range(0.85, 1.2),
    periWiden: rng.range(0.2, 1.1),
    periFlare: clamp(tr.periFlare + rng.range(-0.1, 0.1), 0.05, 0.8),
    ribs: tr.ribs,
    lid: o.lid ?? tr.lid,
    lidLen: rng.range(0.98, 1.12),
    lidWid: rng.range(0.82, 1.02) * (squat ? 0.75 : 1),
    lidDome: rng.range(0.05, 0.13),
    lidRise: squat ? rng.range(0.4, 1.2) : rng.range(-0.1, 0.35),
    spur: rng.range(0.015, 0.045),
    wings: u < 0.6 ? tr.wings * (1 - u) * rng.range(0.8, 1.2) : 0,
    fringe: rng.range(0.6, 1.3),
    wall: 0.012,
    fluid: rng.range(0.3, 0.45),
    baseRadius: o.tendrilRadius,
    quirk: rng.int(100000),
  };
}

export function makePitcherLook(rng: Rng, pal: Palette, tr: PitcherTraits, o: PitcherGenOpts): PitcherLook {
  const pattern = o.pattern ?? (rng.chance(0.75) ? tr.pattern : tr.altPattern);
  const altBody = rng.chance(o.upper ? 0.5 : 0.2);
  const base = jitterRgb(rng, altBody ? mixRgb(pal.body, pal.bodyAlt, rng.range(0.3, 0.8)) : pal.body, 0.035);
  return {
    pattern,
    base,
    mark: jitterRgb(rng, pal.mark, 0.03),
    peristome: jitterRgb(rng, pal.peristome, 0.03),
    periStripe: pal.periStripe,
    periStripeAmt: tr.periStripeAmt * rng.range(0.7, 1),
    interior: jitterRgb(rng, pal.interior, 0.03),
    lid: jitterRgb(rng, mixRgb(pal.lid, base, 0.5), 0.03),
    cells: clamp(Math.round(tr.cells + rng.range(-1.5, 1.5)), 3, 16),
    density: clamp(tr.density + rng.range(-0.15, 0.15), 0.1, 1),
    contrast: rng.range(0.8, 1),
    gloss: clamp(tr.gloss + rng.range(-0.1, 0.1), 0.2, 1),
    flush: rng.chance(0.5) ? rng.range(0.15, 0.6) : 0,
    seed: rng.int(997),
  };
}
