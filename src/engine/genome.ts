// Seed -> inherited traits of a plant.
import { hsl } from '../core/color';
import { Rng } from '../core/rng';
import { makePalette, makePitcherTraits } from './pitcherGen';
import type { Genome } from './types';

export function makeGenome(seed: number): Genome {
  const rng = new Rng(seed * 2654435761 + 12345);
  const palette = makePalette(rng);
  const traits = makePitcherTraits(rng);
  return {
    palette,
    traits,
    divergence: rng.chance(0.7) ? 2.4 + rng.range(-0.08, 0.08) : 2.513 + rng.range(-0.05, 0.05),
    rosetteNodes: Math.round(rng.range(9, 13)),
    rosetteInternode: rng.range(0.0045, 0.007),
    vineInternode: rng.range(0.042, 0.06),
    leafLength: rng.range(0.15, 0.21),
    leafAspect: rng.range(0.24, 0.34),
    leafPetiole: rng.range(0.08, 0.28),
    leafDroop: rng.range(0.7, 1.15),
    leafWave: rng.range(0.01, 0.045),
    lowerPitcher: rng.range(0.07, 0.1),
    upperPitcher: rng.range(0.1, 0.135),
    tendrilFactor: rng.range(0.55, 0.85),
    plastochron: rng.range(2.3, 3.0),
    leafLife: rng.range(40, 48),
    pitcherLife: rng.range(22, 30),
    stemLook: { green: palette.stem, wood: palette.wood, woodStart: rng.range(22, 30), woodSpan: rng.range(25, 40) },
    flowerLook: { tepal: palette.flower, stalk: hsl(0.2, 0.4, 0.38), anther: hsl(0.14, 0.8, 0.6) },
    tendrilColor: palette.tendril,
    // most plants throw the odd sport; a few are thoroughly unstable (drawn last, so older traits are undisturbed)
    mutation: rng.chance(0.25) ? rng.range(0.2, 0.45) : rng.range(0.03, 0.14),
  };
}

const A = ['Mi', 'Ta', 'Lo', 'Ki', 'Su', 'Ra', 'Ne', 'Po', 'Vi', 'Ba', 'Zu', 'Ha', 'Ju', 'Pe', 'Go', 'Wi', 'Ma', 'Du', 'Fi', 'Co'];
const B = ['ro', 'vi', 'la', 'mi', 'ko', 'na', 'bu', 'ri', 'lu', 'pa', 'shi', 'do', 'ne', 'ya', 'to', 'ki'];
const C = ['', '', '', 'n', 's', 'k', 'x', 'l'];
/** A short pet name for a pitcher. */
export function pitcherName(seed: number, id: number): string {
  const r = new Rng(seed * 31 + id * 7919 + 3);
  return r.pick(A) + r.pick(B) + r.pick(C);
}
