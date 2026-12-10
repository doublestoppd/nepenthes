// Appearance descriptors and their encoding into rows of the look table
// (8 RGBA texels per organ). Pure data: a different renderer can read the same rows.
import type { PitcherShape } from './pitcher';

/** sRGB colour, components 0..1 */
export type RGB = [number, number, number];

export type PatternKind = 'none' | 'speckled' | 'blotched' | 'leopard' | 'striped' | 'tiger' | 'veined' | 'flushed' | 'dipped' | 'marbled' | 'eyed';
export const PATTERNS: readonly PatternKind[] = ['none', 'speckled', 'blotched', 'leopard', 'striped', 'tiger', 'veined', 'flushed', 'dipped', 'marbled', 'eyed'];

/**
 * A theme recolours one pitcher with pigments no real plant has. Only the colours and the kind of marking change:
 * they go through the same skin as a natural pitcher (cells, vessels, bloom, translucency, ageing), so a themed
 * pitcher still looks grown. Nothing is animated.
 */
export interface Theme {
  name: string;
  pattern: PatternKind;
  base: RGB;
  mark: RGB;
  peristome: RGB;
  periStripe: RGB;
  interior: RGB;
  lid: RGB;
}
const T = (name: string, pattern: PatternKind, base: RGB, mark: RGB, peristome: RGB, periStripe: RGB, interior: RGB, lid: RGB): Theme => ({ name, pattern, base, mark, peristome, periStripe, interior, lid });
/** Theme 0 is the pitcher's natural look; these are numbered from 1 in this order. */
export const THEME_TABLE: readonly Theme[] = [
  T('midnight', 'speckled', [0.1, 0.09, 0.34], [0.3, 0.85, 0.92], [0.22, 0.7, 0.88], [0.05, 0.05, 0.26], [0.5, 0.74, 0.9], [0.13, 0.12, 0.42]),
  T('orchid', 'blotched', [0.88, 0.66, 0.92], [0.5, 0.08, 0.56], [0.78, 0.16, 0.62], [0.97, 0.82, 0.95], [0.96, 0.86, 0.96], [0.8, 0.52, 0.88]),
  T('glacier', 'veined', [0.8, 0.92, 0.97], [0.12, 0.42, 0.8], [0.2, 0.52, 0.86], [0.9, 0.97, 1.0], [0.62, 0.84, 0.96], [0.7, 0.87, 0.96]),
  T('ember', 'marbled', [0.08, 0.055, 0.05], [1.0, 0.42, 0.05], [0.95, 0.3, 0.04], [0.1, 0.04, 0.03], [0.9, 0.34, 0.06], [0.14, 0.07, 0.05]),
  T('lagoon', 'leopard', [0.12, 0.72, 0.66], [0.03, 0.17, 0.42], [0.04, 0.26, 0.5], [0.3, 0.9, 0.8], [0.7, 0.93, 0.86], [0.1, 0.6, 0.6]),
  T('sherbet', 'flushed', [1.0, 0.86, 0.46], [1.0, 0.32, 0.56], [1.0, 0.45, 0.5], [1.0, 0.9, 0.6], [1.0, 0.93, 0.76], [1.0, 0.7, 0.5]),
  T('ultraviolet', 'eyed', [0.38, 0.12, 0.74], [0.76, 1.0, 0.2], [0.62, 0.9, 0.18], [0.24, 0.06, 0.5], [0.8, 0.66, 0.96], [0.32, 0.1, 0.62]),
  T('bone', 'veined', [0.93, 0.9, 0.82], [0.13, 0.1, 0.1], [0.2, 0.16, 0.15], [0.88, 0.84, 0.74], [0.82, 0.74, 0.66], [0.88, 0.85, 0.76]),
  T('bubblegum', 'speckled', [1.0, 0.56, 0.76], [0.28, 0.74, 0.96], [0.3, 0.7, 0.95], [1.0, 0.8, 0.9], [1.0, 0.86, 0.92], [0.98, 0.5, 0.72]),
  T('toxic', 'tiger', [0.7, 0.95, 0.1], [0.08, 0.05, 0.12], [0.12, 0.07, 0.16], [0.6, 0.9, 0.1], [0.86, 1.0, 0.5], [0.6, 0.88, 0.1]),
  T('sunset', 'dipped', [1.0, 0.62, 0.15], [0.5, 0.1, 0.56], [0.62, 0.12, 0.5], [1.0, 0.7, 0.2], [1.0, 0.84, 0.56], [0.7, 0.2, 0.5]),
  T('storm', 'marbled', [0.33, 0.39, 0.48], [0.9, 0.93, 0.97], [0.84, 0.88, 0.94], [0.25, 0.3, 0.4], [0.7, 0.76, 0.84], [0.4, 0.46, 0.55]),
  T('cobalt', 'striped', [0.07, 0.2, 0.82], [1.0, 0.8, 0.2], [0.98, 0.74, 0.16], [0.05, 0.12, 0.55], [0.6, 0.72, 0.98], [0.08, 0.2, 0.74]),
  T('coral', 'blotched', [0.97, 0.76, 0.7], [0.82, 0.2, 0.3], [0.9, 0.3, 0.34], [1.0, 0.86, 0.8], [1.0, 0.9, 0.86], [0.95, 0.62, 0.58]),
  T('abyss', 'eyed', [0.035, 0.055, 0.1], [0.1, 0.92, 0.72], [0.1, 0.8, 0.66], [0.02, 0.04, 0.08], [0.08, 0.4, 0.42], [0.04, 0.07, 0.13]),
  T('peacock', 'leopard', [0.05, 0.52, 0.47], [0.2, 0.14, 0.72], [0.9, 0.72, 0.2], [0.1, 0.3, 0.6], [0.4, 0.84, 0.74], [0.06, 0.4, 0.5]),
];
export const THEMES: readonly string[] = THEME_TABLE.map((t) => t.name);

export interface PitcherLook {
  pattern: PatternKind;
  base: RGB;
  mark: RGB;
  peristome: RGB;
  periStripe: RGB;
  /** 0..1 strength of peristome striping */
  periStripeAmt: number;
  interior: RGB;
  lid: RGB;
  /** pattern cells round the circumference (integer) */
  cells: number;
  /** 0..1 how much of the surface the pattern covers */
  density: number;
  /** 0..1 */
  contrast: number;
  /** 0..1 */
  gloss: number;
  /** 0..1 soft blush of the mark colour toward the top */
  flush: number;
  seed: number;
  /** 0 or absent = natural; otherwise 1 + an index into THEMES */
  theme?: number;
}

export interface LeafLook {
  top: RGB;
  under: RGB;
  midrib: RGB;
  gloss: number;
  seed: number;
}

export interface StemLook {
  green: RGB;
  wood: RGB;
  /** age in days at which the stem starts to turn woody, and how long it takes */
  woodStart: number;
  woodSpan: number;
}

export interface FlowerLook {
  tepal: RGB;
  stalk: RGB;
  anther: RGB;
}

/** texels 0-7: colours and markings; 8-9: a pitcher's fluid (see writeLooks) */
export const LOOK_ROW_TEXELS = 10;
export const LOOK_ROW_FLOATS = LOOK_ROW_TEXELS * 4;

const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
function put(out: Float32Array, texel: number, c: RGB, a: number): void {
  out[texel * 4] = lin(c[0]);
  out[texel * 4 + 1] = lin(c[1]);
  out[texel * 4 + 2] = lin(c[2]);
  out[texel * 4 + 3] = a;
}

export function encodePitcherLook(look: PitcherLook, shape: PitcherShape, senescence: number, out = new Float32Array(LOOK_ROW_FLOATS), theme = look.theme ?? 0): Float32Array {
  let rmax = 0;
  for (const r of shape.profile) rmax = Math.max(rmax, r);
  // a theme swaps the pigments and the kind of marking; layout, size of the marks and finish stay the pitcher's own
  const th = THEME_TABLE[Math.round(theme) - 1];
  const k = th ?? look;
  put(out, 0, k.base, PATTERNS.indexOf(k.pattern));
  put(out, 1, k.mark, Math.max(2, Math.round(look.cells)));
  put(out, 2, k.peristome, th ? Math.max(0.35, look.periStripeAmt) : look.periStripeAmt);
  put(out, 3, k.interior, look.seed % 997);
  put(out, 4, k.periStripe, th ? Math.max(0.8, look.contrast) : look.contrast);
  out[20] = senescence;
  out[21] = look.gloss;
  out[22] = th ? Math.min(look.flush, 0.25) : look.flush;
  out[23] = 2 * Math.PI * rmax; // circumference / height: keeps pattern cells roughly square
  put(out, 6, k.lid, shape.ribs);
  out[28] = th ? Math.min(0.85, Math.max(0.45, look.density)) : Math.min(1, Math.max(0, look.density));
  out[29] = 0;
  out[30] = 0;
  out[31] = 0;
  return out;
}

export function encodeLeafLook(look: LeafLook, senescence: number, out = new Float32Array(LOOK_ROW_FLOATS)): Float32Array {
  out.fill(0);
  put(out, 0, look.top, 0);
  put(out, 1, look.under, 0);
  put(out, 2, look.midrib, 0);
  out[15] = look.seed % 997;
  out[20] = senescence;
  out[21] = look.gloss;
  return out;
}

export function encodeStemLook(look: StemLook, senescence: number, out = new Float32Array(LOOK_ROW_FLOATS)): Float32Array {
  out.fill(0);
  put(out, 0, look.green, 0);
  put(out, 1, look.wood, 0);
  out[20] = senescence;
  out[21] = 0.3;
  out[28] = look.woodStart;
  out[29] = look.woodSpan;
  return out;
}

export function encodeFlowerLook(look: FlowerLook, senescence: number, out = new Float32Array(LOOK_ROW_FLOATS)): Float32Array {
  out.fill(0);
  put(out, 0, look.tepal, 0);
  put(out, 1, look.stalk, 0);
  put(out, 2, look.anther, 0);
  out[20] = senescence;
  out[21] = 0.35;
  return out;
}
