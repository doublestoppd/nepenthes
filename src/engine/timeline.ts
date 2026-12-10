// Pure functions of (organ, time): how far each organ has developed or decayed.
// Geometry at any moment is a function of these, so replay and reload are exact.
import { clamp01, mix, smoothstep } from '../core/vec';
import type { LeafPose } from '../geom/leaf';
import type { PitcherPose } from '../geom/pitcher';
import type { Axis, FlowerOrgan, LeafOrgan, PitcherOrgan } from './types';

export const LEAF_SENESCE_DAYS = 7;
export const PITCHER_SENESCE_DAYS = 7;
export const LID_OPEN_DAYS = 1.6;
export const FLOWER_GROW_DAYS = 9;
export const FLOWER_BLOOM_DAYS = 16;
export const FLOWER_FADE_DAYS = 8;
export const FEED_INTERVAL_DAYS = 3;

export function leafPose(leaf: LeafOrgan, t: number): LeafPose {
  return { grow: clamp01((t - leaf.bornAt) / leaf.growDays), wither: leafSenescence(leaf, t) };
}
export function leafSenescence(leaf: LeafOrgan, t: number): number {
  return clamp01((t - leaf.dieAt) / LEAF_SENESCE_DAYS);
}
export function leafVisible(leaf: LeafOrgan, t: number): boolean {
  return t >= leaf.bornAt && t < leaf.shedAt;
}
/** Tendril extension 0..1. Starts once the leaf is partly unfurled. */
export function tendrilGrow(leaf: LeafOrgan, t: number): number {
  return clamp01((t - leaf.bornAt - leaf.growDays * 0.45) / (leaf.growDays * 0.75));
}
export function pitcherPose(p: PitcherOrgan, t: number): PitcherPose {
  return {
    // drawn from half a day before startAt (see PITCHER_LEAD), growing from nothing
    grow: clamp01((t - p.startAt + 0.5) / (p.growDays + 0.5)),
    lidOpen: clamp01((t - p.openAt) / LID_OPEN_DAYS),
    wither: clamp01((t - p.dieAt - 2) / PITCHER_SENESCE_DAYS),
  };
}
/** 1 for a bud just emerging, falling to 0 a couple of days after the lid has opened: drives colouring up. */
export function pitcherYouth(p: PitcherOrgan, t: number): number {
  return 1 - clamp01((t - p.startAt + 0.5) / (p.openAt + 2.5 - p.startAt));
}
export function pitcherSenescence(p: PitcherOrgan, t: number): number {
  return clamp01((t - p.dieAt) / PITCHER_SENESCE_DAYS);
}
/** Days a dead pitcher takes to drop away and vanish once it lets go. */
export const PITCHER_FALL_DAYS = 0.35;
/** Days over which a shed leaf fades out. */
export const LEAF_FADE_DAYS = 0.6;
/**
 * The end of a pitcher: `droop` 0..1 as it loses its hold and sags, then `fall` 0..1 as it drops away and fades.
 * At fall 1 it is gone. It always goes before its leaf is shed.
 */
export function pitcherEnd(p: PitcherOrgan, leaf: LeafOrgan, t: number): { droop: number; fall: number } {
  const fallAt = Math.min(leaf.shedAt - PITCHER_FALL_DAYS - 0.05, p.dieAt + 2 + PITCHER_SENESCE_DAYS + 0.4);
  const d = clamp01((t - p.dieAt - 1) / (fallAt - p.dieAt - 1));
  return { droop: d * d * (3 - 2 * d), fall: clamp01((t - fallAt) / PITCHER_FALL_DAYS) };
}
/** 0..1 over the last hours before a leaf is shed. */
export function leafFade(leaf: LeafOrgan, t: number): number {
  return clamp01((t - (leaf.shedAt - LEAF_FADE_DAYS)) / LEAF_FADE_DAYS);
}
/** Days an insect stays visible in the fluid before it is digested away. */
export const DIGEST_DAYS = 2.5;
/**
 * What stands in a pitcher at time t. `humidity` is the air's moisture, 0..1 (the mist level).
 * level: 0 = as low as the fluid goes, 1 = full. A pitcher fills in the days before its lid lifts, loses fluid in dry
 * air and gains it back in damp air, and dries out as it dies.
 * prey: 1 just after an insect has fallen in, falling to 0 as it is digested. murk: 0 clear .. 1 after many meals.
 */
export function pitcherFluid(p: PitcherOrgan, t: number, humidity: number): { level: number; prey: number; murk: number } {
  const fill = smoothstep(p.openAt - 3.5, p.openAt + 0.5, t);
  const air = mix(0.3, 1, smoothstep(0.08, 0.55, humidity));
  const alive = 1 - smoothstep(p.dieAt, p.dieAt + 4, t);
  let last = -1e9, meals = 0;
  for (const f of p.fed) {
    if (f > t) continue;
    meals++;
    if (f > last) last = f;
  }
  const age = t - last;
  return { level: clamp01(fill * air * alive), prey: age < DIGEST_DAYS ? 1 - smoothstep(0.15, 1, age / DIGEST_DAYS) : 0, murk: Math.min(1, meals / 5) };
}

export type PitcherStage = 'bud' | 'growing' | 'opening' | 'mature' | 'fading' | 'withered';
export function pitcherStage(p: PitcherOrgan, t: number): PitcherStage {
  if (t < p.startAt + p.growDays * 0.3) return 'bud';
  if (t < p.openAt) return 'growing';
  if (t < p.openAt + LID_OPEN_DAYS) return 'opening';
  if (t < p.dieAt) return 'mature';
  if (t < p.dieAt + PITCHER_SENESCE_DAYS) return 'fading';
  return 'withered';
}
export function canFeed(p: PitcherOrgan, t: number): boolean {
  if (pitcherStage(p, t) !== 'mature') return false;
  const last = p.fed.length ? p.fed[p.fed.length - 1]! : -1e9;
  return t - last >= FEED_INTERVAL_DAYS;
}

/** Length of stem reached at time t, in node units: k + fraction toward node k+1. */
export function axisTip(axis: Axis, t: number): number {
  const n = axis.nodes;
  if (n.length === 0 || t < n[0]!.bornAt) return -1;
  for (let k = n.length - 1; k >= 0; k--) {
    if (t >= n[k]!.bornAt) {
      if (k === n.length - 1) return k;
      const a = n[k]!.bornAt, b = n[k + 1]!.bornAt;
      return k + clamp01((t - a) / Math.max(1e-6, b - a));
    }
  }
  return -1;
}

export function flowerPose(f: FlowerOrgan, t: number): { grow: number; bloom: number; fade: number; visible: boolean } {
  const a = t - f.bornAt;
  return {
    grow: clamp01(a / FLOWER_GROW_DAYS),
    bloom: clamp01((a - FLOWER_GROW_DAYS * 0.8) / (FLOWER_BLOOM_DAYS * 0.7)),
    fade: clamp01((a - FLOWER_GROW_DAYS - FLOWER_BLOOM_DAYS) / FLOWER_FADE_DAYS),
    visible: a >= 0 && a < FLOWER_GROW_DAYS + FLOWER_BLOOM_DAYS + FLOWER_FADE_DAYS + 4,
  };
}
