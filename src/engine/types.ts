// Saved plant state. Plain JSON-serialisable data only.
import type { Frame, Vec3 } from '../core/vec';
import type { LeafShape } from '../geom/leaf';
import type { FlowerLook, LeafLook, PitcherLook, RGB, StemLook } from '../geom/look';
import type { PitcherShape } from '../geom/pitcher';
import type { Palette, PitcherTraits } from './pitcherGen';

/** Plant-wide inherited traits, derived from the seed. */
export interface Genome {
  palette: Palette;
  traits: PitcherTraits;
  /** angle between successive leaves round the stem */
  divergence: number;
  rosetteNodes: number;
  rosetteInternode: number;
  vineInternode: number;
  leafLength: number;
  leafAspect: number;
  leafPetiole: number;
  leafDroop: number;
  leafWave: number;
  lowerPitcher: number;
  upperPitcher: number;
  tendrilFactor: number;
  /** days between leaves at full vigour */
  plastochron: number;
  leafLife: number;
  pitcherLife: number;
  stemLook: StemLook;
  flowerLook: FlowerLook;
  tendrilColor: RGB;
  /** chance, 0..1, that any one pitcher is a mutant: its own form, colours, and perhaps a theme */
  mutation?: number;
}

/** Tunable from the Advanced panel. Affects new growth only. */
export interface GrowthParams {
  growthRate: number;
  internode: number;
  leafSize: number;
  pitcherSize: number;
  branching: number;
  lightPull: number;
  /** multiplies the plant's own mutation gene */
  mutation: number;
  /** 1: there is a shrub to climb; 0: nothing to climb, and the vine trails over the ground */
  support: number;
}
export const DEFAULT_PARAMS: GrowthParams = { growthRate: 1, internode: 1, leafSize: 1, pitcherSize: 1, branching: 1, lightPull: 1, mutation: 1, support: 1 };

export interface PitcherOrgan {
  id: number;
  row: number;
  name: string;
  upper: boolean;
  /** true if this pitcher mutated away from the plant's usual form */
  mutant?: boolean;
  shape: PitcherShape;
  look: PitcherLook;
  /** final placement: origin = end of the tendril */
  frame: Frame;
  /** day the bud starts to swell */
  startAt: number;
  growDays: number;
  /** day the lid starts to lift */
  openAt: number;
  /** day browning starts */
  dieAt: number;
  /** days on which it was fed */
  fed: number[];
}

export interface TendrilOrgan {
  /** control points, world space, from the leaf tip to the pitcher base */
  pts: Vec3[];
  r0: number;
  r1: number;
  coiled: boolean;
  pitcher: PitcherOrgan | null;
}

export interface LeafOrgan {
  id: number;
  row: number;
  bornAt: number;
  growDays: number;
  /** day yellowing starts */
  dieAt: number;
  /** day the leaf (with its tendril and pitcher) drops */
  shedAt: number;
  anchor: Vec3;
  dir: Vec3;
  side: Vec3;
  stemDir: Vec3;
  shape: LeafShape;
  look: LeafLook;
  tendril: TendrilOrgan | null;
}

export interface StemNode {
  pos: Vec3;
  radius: number;
  /** day the growing tip reaches this node */
  bornAt: number;
  leaf: LeafOrgan | null;
}

export interface FlowerOrgan {
  id: number;
  row: number;
  bornAt: number;
  /** node the spike rises from */
  node: number;
  dir: Vec3;
  length: number;
  count: number;
  seed: number;
}

export type AxisKind = 'main' | 'basal' | 'branch';

export interface Axis {
  id: number;
  row: number;
  kind: AxisKind;
  bornAt: number;
  nodes: StemNode[];
  heading: Vec3;
  /** phyllotaxis reference direction, carried along the stem */
  ref: Vec3;
  phase0: number;
  rosetteNodes: number;
  ended: boolean;
  flowers: FlowerOrgan[];
  /** scale of the first leaves (seedlings and young shoots start small) */
  startSize: number;
}

export interface CareState {
  water: number;
  mist: number;
  food: number;
  /** smoothed 0..1 */
  health: number;
  /** when set, the plant needs no care: levels stay full and growth is never held back */
  carefree?: boolean;
}

export interface PlantState {
  version: 1;
  seed: number;
  genome: Genome;
  params: GrowthParams;
  /** age in days */
  time: number;
  axes: Axis[];
  care: CareState;
  nextId: number;
  nextRow: number;
  nextBranchCheck: number;
  nextFlowerAt: number;
  fedCount: number;
}

export interface Env {
  /** unit vector toward the light */
  lightDir: Vec3;
}
