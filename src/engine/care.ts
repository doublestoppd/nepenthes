// Care levels and their effect on vigour.
import { clamp01 } from '../core/vec';
import type { CareState } from './types';

/** Days for each level to run from full to empty. */
export const DRAIN_DAYS = { water: 8, mist: 4.5, food: 16 } as const;

export function newCare(): CareState {
  return { water: 0.85, mist: 0.8, food: 0.6, health: 0.9 };
}

/** Instantaneous wellbeing 0..1 from the three levels. */
export function wellbeing(c: CareState): number {
  const w = clamp01(c.water / 0.35), m = clamp01(c.mist / 0.3), f = clamp01(c.food / 0.25);
  return clamp01(0.5 * w + 0.3 * m + 0.2 * f) * (0.4 + 0.6 * Math.min(w, 1));
}

export function drainCare(c: CareState, days: number): void {
  if (c.carefree) {
    c.water = Math.max(c.water, 0.9);
    c.mist = Math.max(c.mist, 0.9);
    c.food = Math.max(c.food, 0.8);
    c.health = clamp01(c.health + (1 - c.health) * (1 - Math.exp(-days / 3)));
    return;
  }
  c.water = clamp01(c.water - days / DRAIN_DAYS.water);
  c.mist = clamp01(c.mist - days / DRAIN_DAYS.mist);
  c.food = clamp01(c.food - days / DRAIN_DAYS.food);
  const target = wellbeing(c);
  // health follows wellbeing with a lag of a few days
  const k = 1 - Math.exp(-days / 3);
  c.health = clamp01(c.health + (target - c.health) * k);
}

/** Growth speed multiplier. A neglected plant slows right down but does not die. */
export function vigour(c: CareState): number {
  return 0.12 + 0.88 * c.health;
}

export type Mood = 'thriving' | 'content' | 'thirsty' | 'parched' | 'dry air' | 'hungry' | 'struggling';
export function mood(c: CareState): Mood {
  if (c.water < 0.12) return 'parched';
  if (c.water < 0.3) return 'thirsty';
  if (c.mist < 0.22) return 'dry air';
  if (c.food < 0.15) return 'hungry';
  if (c.health < 0.45) return 'struggling';
  return c.health > 0.8 ? 'thriving' : 'content';
}

export function water(c: CareState): void {
  c.water = clamp01(c.water + 0.55);
}
export function mist(c: CareState): void {
  c.mist = clamp01(c.mist + 0.5);
}
