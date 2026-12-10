// Plain mesh data and helpers. No three.js here: these arrays can feed any engine.
import type { Frame, Vec3 } from '../core/vec';

/** Part codes written into meta.y; the shader shades each differently. */
export const Part = {
  stem: 0,
  tendril: 1,
  leaf: 2,
  body: 3,
  interior: 4,
  peristome: 5,
  lidTop: 6,
  lidUnder: 7,
  wing: 8,
  fluid: 9,
  flower: 10,
} as const;

export interface MeshData {
  /** xyz positions */
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  /** organ-local coordinates used by procedural patterns (unitless) */
  local: Float32Array;
  /** x: organ row (look table index), y: part code, z: sway weight, w: rigid swing factor */
  meta: Float32Array;
  /** point at which the wind field is evaluated (own position, or a pivot for rigid organs) */
  swayPos: Float32Array;
  index: Uint32Array;
  vertexCount: number;
  indexCount: number;
}

export class MeshBuilder {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  local: Float32Array;
  meta: Float32Array;
  swayPos: Float32Array;
  index: Uint32Array;
  nv = 0;
  ni = 0;

  constructor(vcap = 2048, icap = 8192) {
    this.position = new Float32Array(vcap * 3);
    this.normal = new Float32Array(vcap * 3);
    this.uv = new Float32Array(vcap * 2);
    this.local = new Float32Array(vcap * 3);
    this.meta = new Float32Array(vcap * 4);
    this.swayPos = new Float32Array(vcap * 3);
    this.index = new Uint32Array(icap);
  }

  private growV(need: number): void {
    let cap = this.position.length / 3;
    if (this.nv + need <= cap) return;
    while (cap < this.nv + need) cap *= 2;
    const g = (a: Float32Array, k: number) => {
      const b = new Float32Array(cap * k);
      b.set(a.subarray(0, this.nv * k));
      return b;
    };
    this.position = g(this.position, 3);
    this.normal = g(this.normal, 3);
    this.uv = g(this.uv, 2);
    this.local = g(this.local, 3);
    this.meta = g(this.meta, 4);
    this.swayPos = g(this.swayPos, 3);
  }
  private growI(need: number): void {
    let cap = this.index.length;
    if (this.ni + need <= cap) return;
    while (cap < this.ni + need) cap *= 2;
    const b = new Uint32Array(cap);
    b.set(this.index.subarray(0, this.ni));
    this.index = b;
  }

  /** Add a vertex; returns its index. Normal may be filled later. */
  vert(p: Vec3, uvx: number, uvy: number, part: number, loc?: Vec3): number {
    this.growV(1);
    const i = this.nv++;
    this.position[i * 3] = p[0];
    this.position[i * 3 + 1] = p[1];
    this.position[i * 3 + 2] = p[2];
    this.uv[i * 2] = uvx;
    this.uv[i * 2 + 1] = uvy;
    this.meta[i * 4 + 1] = part;
    if (loc) {
      this.local[i * 3] = loc[0];
      this.local[i * 3 + 1] = loc[1];
      this.local[i * 3 + 2] = loc[2];
    }
    return i;
  }
  setNormal(i: number, n: Vec3): void {
    this.normal[i * 3] = n[0];
    this.normal[i * 3 + 1] = n[1];
    this.normal[i * 3 + 2] = n[2];
  }
  tri(a: number, b: number, c: number): void {
    this.growI(3);
    this.index[this.ni++] = a;
    this.index[this.ni++] = b;
    this.index[this.ni++] = c;
  }
  getPos(i: number): Vec3 {
    return [this.position[i * 3]!, this.position[i * 3 + 1]!, this.position[i * 3 + 2]!];
  }

  /**
   * Add a parametric grid of (nu+1) x (nv+1) vertices. f(i,j) gives the position.
   * Normals come from central differences on the grid, so they are smooth and
   * exact at seams when wrapU is set (column nu coincides with column 0).
   * Returns the index of the first vertex. Vertex (i,j) is at start + j*(nu+1) + i.
   */
  grid(
    nu: number,
    nv: number,
    f: (i: number, j: number) => Vec3,
    opt: { part: number; wrapU?: boolean; flip?: boolean; uv?: (i: number, j: number) => [number, number]; local?: (i: number, j: number, p: Vec3) => Vec3 },
  ): number {
    const start = this.nv;
    const w = nu + 1;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const p = f(i, j);
        const t = opt.uv ? opt.uv(i, j) : ([i / nu, j / nv] as [number, number]);
        this.vert(p, t[0], t[1], opt.part, opt.local ? opt.local(i, j, p) : undefined);
      }
    }
    const P = this.position;
    const sgn = opt.flip ? -1 : 1;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        let i0 = i - 1, i1 = i + 1;
        if (opt.wrapU) {
          if (i0 < 0) i0 = nu - 1;
          if (i1 > nu) i1 = 1;
        } else {
          if (i0 < 0) i0 = 0;
          if (i1 > nu) i1 = nu;
        }
        const j0 = j > 0 ? j - 1 : 0, j1 = j < nv ? j + 1 : nv;
        const a = (start + j * w + i0) * 3, b = (start + j * w + i1) * 3;
        const c = (start + j0 * w + i) * 3, d = (start + j1 * w + i) * 3;
        const ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, uz = P[b + 2]! - P[a + 2]!;
        const vx = P[d]! - P[c]!, vy = P[d + 1]! - P[c + 1]!, vz = P[d + 2]! - P[c + 2]!;
        let nx = (uy * vz - uz * vy) * sgn, ny = (uz * vx - ux * vz) * sgn, nz = (ux * vy - uy * vx) * sgn;
        const l = Math.hypot(nx, ny, nz);
        if (l > 1e-20) {
          nx /= l;
          ny /= l;
          nz /= l;
        } else {
          nx = 0;
          ny = 1;
          nz = 0;
        }
        const k = (start + j * w + i) * 3;
        this.normal[k] = nx;
        this.normal[k + 1] = ny;
        this.normal[k + 2] = nz;
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = start + j * w + i, b = a + 1, c = a + w, d = c + 1;
        if (opt.flip) {
          this.tri(a, c, b);
          this.tri(b, c, d);
        } else {
          this.tri(a, b, c);
          this.tri(b, d, c);
        }
      }
    }
    return start;
  }

  /** Copy the normal of vertex src onto dst (used to fix degenerate poles). */
  copyNormal(dst: number, src: number): void {
    this.normal[dst * 3] = this.normal[src * 3]!;
    this.normal[dst * 3 + 1] = this.normal[src * 3 + 1]!;
    this.normal[dst * 3 + 2] = this.normal[src * 3 + 2]!;
  }

  /** Transform vertices [from, to) by a rigid frame (positions and normals). */
  transform(from: number, to: number, f: Frame): void {
    const P = this.position, N = this.normal;
    for (let i = from; i < to; i++) {
      const k = i * 3;
      const x = P[k]!, y = P[k + 1]!, z = P[k + 2]!;
      P[k] = f.o[0] + f.x[0] * x + f.y[0] * y + f.z[0] * z;
      P[k + 1] = f.o[1] + f.x[1] * x + f.y[1] * y + f.z[1] * z;
      P[k + 2] = f.o[2] + f.x[2] * x + f.y[2] * y + f.z[2] * z;
      const a = N[k]!, b = N[k + 1]!, c = N[k + 2]!;
      N[k] = f.x[0] * a + f.y[0] * b + f.z[0] * c;
      N[k + 1] = f.x[1] * a + f.y[1] * b + f.z[1] * c;
      N[k + 2] = f.x[2] * a + f.y[2] * b + f.z[2] * c;
    }
  }

  /** Set the organ row for a vertex range. */
  setOrgan(from: number, to: number, row: number): void {
    for (let i = from; i < to; i++) this.meta[i * 4] = row;
  }
  /** Rigid sway: the whole range follows the wind sampled at one pivot and swings about it. */
  setSwayRigid(from: number, to: number, pivot: Vec3, weight: number, rigid: number): void {
    for (let i = from; i < to; i++) {
      this.meta[i * 4 + 2] = weight;
      this.meta[i * 4 + 3] = rigid;
      this.swayPos[i * 3] = pivot[0];
      this.swayPos[i * 3 + 1] = pivot[1];
      this.swayPos[i * 3 + 2] = pivot[2];
    }
  }
  /**
   * Give flexible vertices the point they belong to (a leaf's attachment to the stem). The shader samples the wind
   * for them at their own position, and uses this point only as the place a shed organ shrivels back to.
   */
  setAnchor(from: number, to: number, p: Vec3): void {
    for (let i = from; i < to; i++) {
      this.swayPos[i * 3] = p[0];
      this.swayPos[i * 3 + 1] = p[1];
      this.swayPos[i * 3 + 2] = p[2];
    }
  }
  /** Flexible sway for one vertex: wind sampled at its own rest position. */
  setSwayFlex(i: number, weight: number): void {
    this.meta[i * 4 + 2] = weight;
    this.meta[i * 4 + 3] = 0;
    this.swayPos[i * 3] = this.position[i * 3]!;
    this.swayPos[i * 3 + 1] = this.position[i * 3 + 1]!;
    this.swayPos[i * 3 + 2] = this.position[i * 3 + 2]!;
  }

  finish(): MeshData {
    return {
      position: this.position.slice(0, this.nv * 3),
      normal: this.normal.slice(0, this.nv * 3),
      uv: this.uv.slice(0, this.nv * 2),
      local: this.local.slice(0, this.nv * 3),
      meta: this.meta.slice(0, this.nv * 4),
      swayPos: this.swayPos.slice(0, this.nv * 3),
      index: this.index.slice(0, this.ni),
      vertexCount: this.nv,
      indexCount: this.ni,
    };
  }
}

/** Concatenate meshes into one (indices rebased). */
export function mergeMeshes(parts: readonly MeshData[]): MeshData {
  let nv = 0, ni = 0;
  for (const p of parts) {
    nv += p.vertexCount;
    ni += p.indexCount;
  }
  const out: MeshData = {
    position: new Float32Array(nv * 3),
    normal: new Float32Array(nv * 3),
    uv: new Float32Array(nv * 2),
    local: new Float32Array(nv * 3),
    meta: new Float32Array(nv * 4),
    swayPos: new Float32Array(nv * 3),
    index: new Uint32Array(ni),
    vertexCount: nv,
    indexCount: ni,
  };
  let v = 0, i = 0;
  for (const p of parts) {
    out.position.set(p.position, v * 3);
    out.normal.set(p.normal, v * 3);
    out.uv.set(p.uv, v * 2);
    out.local.set(p.local, v * 3);
    out.meta.set(p.meta, v * 4);
    out.swayPos.set(p.swayPos, v * 3);
    for (let k = 0; k < p.indexCount; k++) out.index[i + k] = p.index[k]! + v;
    v += p.vertexCount;
    i += p.indexCount;
  }
  return out;
}
