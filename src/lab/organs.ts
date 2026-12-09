// Lab sets for leaves, tendrils and stems (stages 2 and 3). Filled in as those organs are built.
import type { Vec3 } from '../core/vec';
import type { MeshBuilder } from '../geom/mesh';
import type { LookTable } from '../render/plantMaterial';

export function buildLabOrgans(
  _set: string,
  _seed: number,
  _solid: MeshBuilder,
  _sheet: MeshBuilder,
  _look: LookTable,
  _labels: { text: string; at: Vec3 }[],
  _q: URLSearchParams,
): { x: number; y: number; cy: number } {
  return { x: 0.5, y: 0.4, cy: 0.1 };
}
