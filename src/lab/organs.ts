// Lab sets built from the real growth engine: one leaf unit, a stem, a whole plant.
import * as THREE from 'three';
import type { Vec3 } from '../core/vec';
import { advance, allLeaves, createPlant } from '../engine/grow';
import { WORLD, potRadiusAt, trellisBars } from '../engine/world';
import type { MeshBuilder } from '../geom/mesh';
import { buildAxis, buildLeafUnit, buildPlant, writeLooks } from '../plantmesh/assemble';
import type { LookTable } from '../render/plantMaterial';

export interface LabResult {
  x: number;
  y: number;
  cy: number;
  cx?: number;
  cz?: number;
  extras?: THREE.Object3D[];
  floorY?: number;
}

export function buildLabOrgans(set: string, seed: number, solid: MeshBuilder, sheet: MeshBuilder, look: LookTable, labels: { text: string; at: Vec3 }[], q: URLSearchParams): LabResult {
  const day = Number(q.get('day') ?? 60);
  const st = createPlant(seed);
  // keep it well looked after while it grows
  for (let d = 0; d < day; d += 1) {
    st.care.water = 0.9;
    st.care.mist = 0.9;
    st.care.food = 0.8;
    advance(st, Math.min(1, day - d));
  }
  const t = Number(q.get('t') ?? st.time);
  writeLooks(st, t, (r, f) => look.setRow(r, f));
  if (set === 'leaf') {
    const want = q.get('upper') === '1';
    const leaves = allLeaves(st).filter((l) => l.tendril?.pitcher && t > l.tendril.pitcher.openAt + 2 && t < l.dieAt && l.tendril.pitcher.upper === want);
    const leaf = leaves[Math.min(leaves.length - 1, Number(q.get('n') ?? leaves.length - 1))];
    if (!leaf) return { x: 0.3, y: 0.3, cy: 0 };
    const a = buildLeafUnit(solid, sheet, leaf, t);
    const b = a.pitcherBase ?? a.leafTip;
    const cx = (leaf.anchor[0] + b[0]) / 2, cz = (leaf.anchor[2] + b[2]) / 2;
    const lo = Math.min(leaf.anchor[1], b[1]) - 0.02, hi = Math.max(leaf.anchor[1], a.leafTip[1]) + 0.08;
    labels.push({ text: `${leaf.tendril!.pitcher!.name} (${leaf.tendril!.pitcher!.shape.family}, ${leaf.tendril!.pitcher!.look.pattern})`, at: [cx, lo, cz] });
    return { x: leaf.shape.length * 0.9, y: hi - lo, cy: (lo + hi) / 2, cx, cz, floorY: lo - 0.001 };
  }
  if (set === 'stem') {
    const axis = st.axes[0]!;
    buildAxis(solid, axis, t);
    for (const n of axis.nodes) {
      const l = n.leaf;
      if (l && t >= l.bornAt && t < l.shedAt) buildLeafUnit(solid, sheet, { ...l, tendril: q.get('tendrils') === '1' ? l.tendril : null }, t);
    }
    let top = 0.1;
    for (const n of axis.nodes) if (n.bornAt <= t) top = Math.max(top, n.pos[1] + 0.12);
    return { x: 0.3, y: top + 0.05, cy: top / 2, floorY: 0 };
  }
  buildPlant(st, t, solid, sheet);
  const extras: THREE.Object3D[] = [];
  const iron = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6, metalness: 0.6 });
  for (const b of trellisBars()) {
    const a = new THREE.Vector3(...b.a), c = new THREE.Vector3(...b.b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r, a.distanceTo(c), 8), iron);
    m.position.copy(a).add(c).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.clone().sub(a).normalize());
    m.castShadow = true;
    extras.push(m);
  }
  const terracotta = new THREE.MeshStandardMaterial({ color: 0xb5673e, roughness: 0.85, side: THREE.DoubleSide });
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(WORLD.potTopR, potRadiusAt(-1), WORLD.potH, 40, 1, true), terracotta);
  pot.position.y = WORLD.potRimY - WORLD.potH / 2;
  pot.castShadow = pot.receiveShadow = true;
  const soil = new THREE.Mesh(new THREE.CircleGeometry(WORLD.potTopR - WORLD.potWall, 40), new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 1 }));
  soil.rotation.x = -Math.PI / 2;
  soil.receiveShadow = true;
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(WORLD.shelfHalfW * 2, 0.012, WORLD.shelfFront - WORLD.shelfBack), iron);
  shelf.position.set(0, WORLD.shelfY - 0.006, (WORLD.shelfFront + WORLD.shelfBack) / 2);
  shelf.receiveShadow = true;
  extras.push(pot, soil, shelf);
  const top = Number(q.get('top') ?? 1.2);
  return { x: 0.45, y: top - WORLD.shelfY, cy: (top + WORLD.shelfY) / 2, extras, floorY: WORLD.shelfY - 0.3 };
}
