// How finely organ meshes are built. 0 is full detail, for a close view; 1 is about half the triangles, for the whole
// plant seen from a distance, where the difference is smaller than a pixel. Shapes, joints and anchors are the same at
// both levels: only the number of facets changes.
let level = 0;

export function setDetail(l: number): void {
  level = l > 0 ? 1 : 0;
}
export function getDetail(): number {
  return level;
}
