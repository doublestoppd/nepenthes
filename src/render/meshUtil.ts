import * as THREE from 'three';
import type { MeshData } from '../geom/mesh';

export function meshDataToGeometry(d: MeshData, target?: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = target ?? new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
  g.setAttribute('aLocal', new THREE.BufferAttribute(d.local, 3));
  g.setAttribute('aMeta', new THREE.BufferAttribute(d.meta, 4));
  g.setAttribute('aSwayPos', new THREE.BufferAttribute(d.swayPos, 3));
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}
