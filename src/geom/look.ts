// Appearance descriptors and their encoding into rows of the look table
// (8 RGBA texels per organ). Pure data: a different renderer can read the same rows.
import type { PitcherShape } from './pitcher';

/** sRGB colour, components 0..1 */
export type RGB = [number, number, number];

export type PatternKind = 'none' | 'speckled' | 'blotched' | 'leopard' | 'striped' | 'tiger' | 'veined' | 'flushed' | 'dipped' | 'marbled' | 'eyed';
export const PATTERNS: readonly PatternKind[] = ['none', 'speckled', 'blotched', 'leopard', 'striped', 'tiger', 'veined', 'flushed', 'dipped', 'marbled', 'eyed'];

/**
 * Themes repaint one pitcher in a style that makes no attempt at realism. Theme 0 is the pitcher's natural look;
 * the rest are numbered from 1 in this order (the shader paints them by number).
 */
export const THEMES: readonly string[] = ['nebula', 'rainbow', 'lava', 'neon grid', 'candy cane', 'polka dot', 'zebra', 'harlequin', 'gold', 'opal', 'glow-worm', 'tie-dye', 'ice', 'honeycomb', 'watermelon', 'pixel'];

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

export const LOOK_ROW_TEXELS = 8;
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
  put(out, 0, look.base, PATTERNS.indexOf(look.pattern));
  put(out, 1, look.mark, Math.max(2, Math.round(look.cells)));
  put(out, 2, look.peristome, look.periStripeAmt);
  put(out, 3, look.interior, look.seed % 997);
  put(out, 4, look.periStripe, look.contrast);
  out[20] = senescence;
  out[21] = look.gloss;
  out[22] = look.flush;
  out[23] = 2 * Math.PI * rmax; // circumference / height: keeps pattern cells roughly square
  put(out, 6, look.lid, shape.ribs);
  // (the theme rides in the whole part of the density float)
  out[28] = Math.max(0, Math.round(theme)) + Math.min(1, Math.max(0, look.density)) * 0.99;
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
