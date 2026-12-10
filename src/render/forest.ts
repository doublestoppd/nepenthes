// The cloud forest the plant lives in: a mossy ridge under stunted, moss-hung trees, with ferns, sedges, boulders and
// a fallen log, and the shrub the plant scrambles up. Everything is laid out once from a fixed seed; only the wind
// moves it. Textures are photographs (Poly Haven, CC0, see assets/CREDITS.md); every shape is built here.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../core/rng';
import { supportShape, terrainY } from '../engine/world';
import groundDiffUrl from '../assets/ground_diff.jpg?url';
import groundNorUrl from '../assets/ground_nor.jpg?url';
import barkDiffUrl from '../assets/bark_diff.jpg?url';
import barkNorUrl from '../assets/bark_nor.jpg?url';
import rockDiffUrl from '../assets/rock_diff.jpg?url';
import rockNorUrl from '../assets/rock_nor.jpg?url';

export interface BackdropUniforms {
  uTop: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
}
export interface Forest {
  group: THREE.Group;
  /** colour of the cloud overhead and of the mist at eye level */
  sky: BackdropUniforms;
  /** advance the wind */
  update(time: number, wind: number): void;
  /** show or hide the shrub the plant climbs */
  setSupport(on: boolean): void;
}

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
// Smooth noise read from a small tiling texture: one lookup instead of the arithmetic it would otherwise take per pixel.
const NOISE = /* glsl */ `
uniform sampler2D uNoise;
float fn(vec3 x) { return texture2D(uNoise, (x.xz + x.y * vec2(0.37, 0.61) + 0.5) / 256.0).r; }
`;
const noiseU = { value: null as THREE.Texture | null };
function noiseTexture(): THREE.Texture {
  const N = 256, px = new Uint8Array(N * N * 4), r = new Rng(4711);
  for (let i = 0; i < px.length; i++) px[i] = Math.floor(r.next() * 256);
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const wind = { uTime: { value: 0 }, uWind: { value: 1 } };

/** Let the wind move a material's geometry: each vertex sways by its uv.y (0 at the root, 1 at the tip). */
function sway(mat: THREE.Material, amp: number, speed: number): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = wind.uTime;
    sh.uniforms.uWind = wind.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
          vec3 o = instanceMatrix[3].xyz;
          #else
          vec3 o = position;
          #endif
          float ph = o.x * 1.7 + o.z * 2.3 + o.y * 0.9;
          float w = uv.y * uv.y * ${amp.toFixed(4)} * uWind;
          // a slow gust that crosses the forest, with a quicker tremble on top
          float gust = 0.6 + 0.4 * sin(uTime * 0.21 + o.x * 0.3 + o.z * 0.22);
          transformed.x += w * gust * (sin(uTime * ${speed.toFixed(2)} + ph) + 0.35 * sin(uTime * ${(speed * 2.7).toFixed(2)} + ph * 1.9));
          transformed.z += w * gust * 0.7 * cos(uTime * ${(speed * 0.83).toFixed(2)} + ph * 1.3);
        }`,
      );
  };
}

/** Moss creeping over a textured surface: thickest on what faces the sky, patchy elsewhere. Also wind-free. */
function mossy(mat: THREE.MeshStandardMaterial, amount: number, scale: number): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = noiseU;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP; varying vec3 vWN;${NOISE}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float mossAmt;
        {
          float n = fn(vWP * ${scale.toFixed(1)}) * 0.6 + fn(vWP * ${(scale * 3.7).toFixed(1)}) * 0.4;
          float fine = fn(vWP * 260.0) * 0.5 + fn(vWP * 90.0) * 0.5;
          float lum = dot(diffuseColor.rgb, vec3(0.33));
          mossAmt = smoothstep(0.42, 0.62, n * 0.75 + (normalize(vWN).y * 0.5 + 0.5) * 0.55 + ${(amount - 0.5).toFixed(2)});
          vec3 mc = mix(vec3(0.10, 0.19, 0.035), vec3(0.30, 0.36, 0.07), fn(vWP * ${(scale * 1.9).toFixed(1)} + 7.0));
          mc *= 0.45 + 0.9 * fine;
          diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.72, 0.74, 0.66), mc * (0.7 + 0.9 * lum), mossAmt);
          // pale lichen flecks on what stays bare
          float li = smoothstep(0.72, 0.8, fn(vWP * ${(scale * 6.0).toFixed(1)} + 3.0)) * (1.0 - mossAmt);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.6), li * 0.55);
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 1.0, mossAmt);');
  };
}

function tex(url: string, srgb: boolean, aniso = 8): THREE.Texture {
  const t = new THREE.TextureLoader().load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A round limb along a line of points, with a radius at each. u runs round it, v along it (in texture repeats). */
function limb(pts: THREE.Vector3[], radii: number[], sides: number, vPerM: number, uRepeat = 1): THREE.BufferGeometry {
  const n = pts.length, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  let t = V(), u = V(1, 0, 0), len = 0;
  const b = V();
  for (let i = 0; i < n; i++) {
    const nt = (i === 0 ? pts[1]!.clone().sub(pts[0]!) : i === n - 1 ? pts[n - 1]!.clone().sub(pts[n - 2]!) : pts[i + 1]!.clone().sub(pts[i - 1]!)).normalize();
    if (i === 0) u = Math.abs(nt.y) < 0.9 ? V(0, 1, 0).cross(nt).normalize() : V(1, 0, 0).cross(nt).normalize();
    else u.sub(nt.clone().multiplyScalar(u.dot(nt))).normalize();
    t = nt;
    b.crossVectors(t, u);
    if (i > 0) len += pts[i]!.distanceTo(pts[i - 1]!);
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const nx = u.x * c + b.x * sn, ny = u.y * c + b.y * sn, nz = u.z * c + b.z * sn;
      pos.push(pts[i]!.x + nx * radii[i]!, pts[i]!.y + ny * radii[i]!, pts[i]!.z + nz * radii[i]!);
      nor.push(nx, ny, nz);
      uv.push((s / sides) * uRepeat, len * vPerM);
    }
    if (i > 0) for (let s = 0; s < sides; s++) {
      const p = (i - 1) * (sides + 1) + s, q = p + sides + 1;
      idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** A crooked line from a to b, bowed and jittered: the course of a trunk or branch. */
function crooked(rng: Rng, a: THREE.Vector3, b: THREE.Vector3, n: number, wobble: number, sag = 0): THREE.Vector3[] {
  const out: THREE.Vector3[] = [], L = a.distanceTo(b);
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = a.clone().lerp(b, t), e = Math.sin(Math.PI * t);
    p.x += rng.gauss() * wobble * L * e;
    p.z += rng.gauss() * wobble * L * e;
    p.y += rng.gauss() * wobble * L * e * 0.5 - sag * L * e;
    out.push(p);
  }
  // smooth it once so the kinks are bends, not corners
  const curve = new THREE.CatmullRomCurve3(out);
  return curve.getPoints(n * 2);
}

/** Flat pieces (fronds, blades, leaves) from triangles; uv.y carries how far each point is from the root. */
class Flat {
  pos: number[] = [];
  uv: number[] = [];
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, wa: number, wb: number, wc: number): void {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.uv.push(0, wa, 0, wb, 0, wc);
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, w0: number, w1: number): void {
    this.tri(a, b, c, w0, w0, w1);
    this.tri(a, c, d, w0, w1, w1);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

/** A fern: a shuttlecock of arching fronds, each a rachis with a row of pinnae down both sides. Unit size. */
function fernGeometry(rng: Rng, fronds: number, droop: number, N = 12): THREE.BufferGeometry {
  const f = new Flat();
  for (let k = 0; k < fronds; k++) {
    const yaw = (k / fronds) * Math.PI * 2 + rng.range(-0.3, 0.3), L = rng.range(0.75, 1.05), lift = rng.range(0.9, 1.25), dr = droop * rng.range(0.8, 1.25);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), side = V(-sy, 0, cy);
    // the rachis rises steeply, arches over and droops at the tip
    const at = (t: number): THREE.Vector3 => {
      const out = L * (0.75 * t + 0.25 * t * t), up = L * (lift * 0.62 * t - dr * 0.75 * t * t * t - 0.12 * t * t);
      return V(cy * out, up, sy * out);
    };
    for (let i = 1; i <= N; i++) {
      const t0 = (i - 1) / N, t1 = i / N, p0 = at(t0), p1 = at(t1);
      const w = 0.006 * (1 - t0);
      f.quad(p0.clone().addScaledVector(side, -w), p0.clone().addScaledVector(side, w), p1.clone().addScaledVector(side, w * 0.8), p1.clone().addScaledVector(side, -w * 0.8), t0, t1);
      if (t1 < 0.16) continue;
      // pinnae: longest a third of the way up, tapering to the tip; they lean toward the tip and droop a little
      const s = (t1 - 0.16) / 0.84, half = L * 0.2 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.62)), 0.8) + 0.012;
      const fwd = p1.clone().sub(p0).normalize(), bw = p0.distanceTo(p1) * 0.46;
      for (const sg of [-1, 1]) {
        const tip = p1.clone().addScaledVector(side, sg * half).addScaledVector(fwd, half * 0.35);
        tip.y -= half * 0.22;
        f.tri(p1.clone().addScaledVector(fwd, -bw), p1.clone().addScaledVector(fwd, bw), tip, t1, t1, Math.min(1, t1 + 0.1));
      }
    }
  }
  return f.build();
}

/** A tuft of narrow arching blades (a sedge). Unit height. */
function tuftGeometry(rng: Rng, blades: number, width: number, spread: number): THREE.BufferGeometry {
  const f = new Flat();
  for (let k = 0; k < blades; k++) {
    const yaw = rng.range(0, Math.PI * 2), L = rng.range(0.6, 1), lean = rng.range(0.15, 1) * spread;
    const d = V(Math.cos(yaw), 0, Math.sin(yaw)), side = V(-d.z, 0, d.x);
    const at = (t: number): THREE.Vector3 => V(d.x * L * lean * t * t, L * (t - 0.35 * lean * t * t), d.z * L * lean * t * t);
    const N = 4;
    for (let i = 1; i <= N; i++) {
      const t0 = (i - 1) / N, t1 = i / N, p0 = at(t0), p1 = at(t1), w0 = width * (1 - t0 * 0.85), w1 = width * (1 - t1 * 0.85) * (i === N ? 0.05 : 1);
      f.quad(p0.clone().addScaledVector(side, -w0), p0.clone().addScaledVector(side, w0), p1.clone().addScaledVector(side, w1), p1.clone().addScaledVector(side, -w1), t0, t1);
    }
  }
  return f.build();
}

/** One small leathery leaf: two halves folded along the midrib. Unit length along +x. */
function leafGeometry(): THREE.BufferGeometry {
  const f = new Flat();
  const a = V(0, 0, 0), tip = V(1, 0, 0), l = V(0.45, 0.07, 0.21), r = V(0.45, 0.07, -0.21);
  f.tri(a, l, tip, 0.3, 0.7, 1);
  f.tri(a, tip, r, 0.3, 1, 0.7);
  return f.build();
}

/** A hanging strand of moss: a narrow ragged ribbon one unit long, hanging down from the origin. */
function strandGeometry(): THREE.BufferGeometry {
  const f = new Flat(), N = 4;
  for (let i = 1; i <= N; i++) {
    const t0 = (i - 1) / N, t1 = i / N;
    const w = (t: number): number => 0.05 * (0.5 + Math.sin(Math.PI * Math.min(1, t * 1.15)) * (1 + 0.5 * Math.sin(t * 23))) * (1 - t * 0.6);
    const x = (t: number): number => 0.03 * Math.sin(t * 9);
    f.quad(V(x(t0) - w(t0), -t0, 0), V(x(t0) + w(t0), -t0, 0), V(x(t1) + w(t1), -t1, 0.01), V(x(t1) - w(t1), -t1, 0.01), t0, t1);
  }
  return f.build();
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, items: { m: THREE.Matrix4; c: THREE.Color }[], shadow = false): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, items.length);
  items.forEach((it, i) => {
    im.setMatrixAt(i, it.m);
    im.setColorAt(i, it.c);
  });
  im.castShadow = shadow;
  im.receiveShadow = true;
  im.frustumCulled = false;
  return im;
}
const place = (p: THREE.Vector3, yaw: number, s: number, tilt = 0, tiltYaw = 0, sy = s): THREE.Matrix4 => {
  const q = new THREE.Quaternion().setFromAxisAngle(V(Math.cos(tiltYaw), 0, Math.sin(tiltYaw)), tilt).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw));
  return new THREE.Matrix4().compose(p, q, V(s, sy, s));
};

export function buildForest(): Forest {
  const group = new THREE.Group();
  const rng = new Rng(90210);
  noiseU.value = noiseTexture();
  const sky: BackdropUniforms = { uTop: { value: new THREE.Color(0xdfe6e4) }, uHorizon: { value: new THREE.Color(0xb9c6c2) } };

  // the cloud itself: nothing but soft light, brighter overhead
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(55, 24, 12),
    new THREE.ShaderMaterial({
      uniforms: sky as unknown as Record<string, THREE.IUniform>,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
uniform vec3 uTop; uniform vec3 uHorizon; varying vec3 vDir;
void main() { gl_FragColor = vec4(mix(uHorizon, uTop, smoothstep(0.0, 0.8, normalize(vDir).y)), 1.0); }`,
    }),
  );
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  group.add(dome);

  // ---------------------------------------------------------------- ground
  {
    const rings = 78, seg = 88, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    pos.push(0, terrainY(0, 0), 0);
    uv.push(0, 0);
    for (let i = 0; i < rings; i++) {
      const r = 0.02 * Math.pow(1.1, i) + i * 0.013;
      for (let s = 0; s < seg; s++) {
        const a = (s / seg) * Math.PI * 2 + (i % 2) * (Math.PI / seg), x = Math.cos(a) * r, z = Math.sin(a) * r;
        pos.push(x, terrainY(x, z), z);
        uv.push(x / 1.15, z / 1.15);
      }
    }
    for (let s = 0; s < seg; s++) idx.push(0, 1 + ((s + 1) % seg), 1 + s);
    for (let i = 0; i + 1 < rings; i++) for (let s = 0; s < seg; s++) {
      const a = 1 + i * seg + s, b = 1 + i * seg + ((s + 1) % seg), c = a + seg, d = b + seg;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: tex(groundDiffUrl, true, 16), normalMap: tex(groundNorUrl, false, 16), roughness: 1, normalScale: new THREE.Vector2(1.3, 1.3) });
    // The photograph is leaf litter with moss in patches. Here the moss wins: thick sphagnum round the plant, thinning
    // into litter and peat further out. A second, finer reading of the same photograph keeps it crisp close up.
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uNoise = noiseU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = transformed;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vWP;${NOISE}`)
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          {
            vec3 fine = texture2D(map, vMapUv * 5.3 + 0.37).rgb;
            float near = 1.0 - smoothstep(0.6, 3.0, length(vWP - cameraPosition));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.45 + 1.4 * fine), 0.75 * near);
            float rho = length(vWP.xz);
            float n = fn(vWP * 2.3) * 0.6 + fn(vWP * 9.0) * 0.4;
            float moss = smoothstep(0.3, 0.6, n + 0.6 * (1.0 - smoothstep(0.25, 2.6, rho)) - 0.02);
            float lum = dot(diffuseColor.rgb, vec3(0.4));
            float grain = fn(vWP * 310.0) * 0.5 + fn(vWP * 120.0) * 0.5;
            vec3 sph = mix(vec3(0.13, 0.2, 0.035), vec3(0.34, 0.36, 0.08), fn(vWP * 5.1 + 4.0));
            sph = mix(sph, vec3(0.42, 0.2, 0.1), smoothstep(0.7, 0.85, fn(vWP * 3.3 + 11.0)) * 0.6);
            vec3 litter = diffuseColor.rgb * vec3(0.3, 0.27, 0.2);
            diffuseColor.rgb = mix(litter, sph * (0.25 + 1.3 * lum) * (0.6 + 0.7 * grain), moss) * (1.0 - 0.45 * smoothstep(2.0, 7.0, rho));
          }`,
        );
    };
    const ground = new THREE.Mesh(g, mat);
    ground.receiveShadow = true;
    ground.frustumCulled = false;
    group.add(ground);
  }
  const onGround = (x: number, z: number, sink = 0): THREE.Vector3 => V(x, terrainY(x, z) - sink, z);
  const polar = (r0: number, r1: number): [number, number] => {
    const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.range(r0 * r0, r1 * r1));
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const green = (h0: number, h1: number, s: number, l0: number, l1: number): THREE.Color => new THREE.Color().setHSL(rng.range(h0, h1), s, rng.range(l0, l1));

  // ---------------------------------------------------------------- moss: sprigs standing out of the cushion
  {
    const f = new Flat();
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4 * Math.sin(k * 5), up = 0.5 + 0.4 * Math.sin(k * 3.1), d = V(Math.cos(a) * (1 - up * 0.5), up, Math.sin(a) * (1 - up * 0.5)), sd = V(-Math.sin(a), 0, Math.cos(a));
      f.tri(sd.clone().multiplyScalar(-0.16), sd.clone().multiplyScalar(0.16), d, 0, 0, 1);
    }
    const items: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    for (let i = 0; i < 7000; i++) {
      const [x, z] = polar(0.01, 1.2);
      if (rng.next() < Math.hypot(x, z) / 1.25) continue;
      items.push({ m: place(onGround(x, z, 0.001), rng.range(0, 6.3), rng.range(0.006, 0.013), rng.range(0, 0.4), rng.range(0, 6.3)), c: green(0.17, 0.26, 0.6, 0.07, 0.17) });
    }
    const mat = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
    group.add(instanced(f.build(), mat, items));
  }

  // ---------------------------------------------------------------- ferns and sedges
  const fernMat = new THREE.MeshStandardMaterial({ roughness: 0.62, side: THREE.DoubleSide });
  sway(fernMat, 0.035, 1.3);
  const fernGeos = [fernGeometry(rng, 7, 0.55), fernGeometry(rng, 9, 0.8), fernGeometry(rng, 6, 0.35)];
  const ferns: { m: THREE.Matrix4; c: THREE.Color }[][] = [[], [], []];
  for (let i = 0; i < 230; i++) {
    const near = i < 100, [x, z] = near ? polar(0.8, 4.5) : polar(4.5, 14);
    // those the camera can come near stay low, so they never stand between it and the plant
    const s = near ? rng.range(0.16, 0.2 + 0.07 * Math.hypot(x, z)) : rng.range(0.45, 1.1);
    ferns[rng.int(3)]!.push({ m: place(onGround(x, z, 0.01), rng.range(0, 6.3), s, rng.range(0, 0.15), rng.range(0, 6.3)), c: green(0.24, 0.33, 0.6, 0.13, 0.27) });
  }
  const sedgeMat = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide });
  sway(sedgeMat, 0.06, 1.7);
  const sedges: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  for (let i = 0; i < 170; i++) {
    const [x, z] = polar(0.42, 6);
    sedges.push({ m: place(onGround(x, z, 0.004), rng.range(0, 6.3), rng.range(0.09, 0.26)), c: green(0.19, 0.28, 0.5, 0.16, 0.32) });
  }
  group.add(instanced(tuftGeometry(rng, 9, 0.012, 0.8), sedgeMat, sedges));

  // ---------------------------------------------------------------- boulders
  {
    const geos: THREE.BufferGeometry[] = [];
    const spots: [number, number, number][] = [[0.95, -0.75, 0.3], [-1.25, 0.5, 0.42], [1.9, 1.5, 0.55], [-2.6, -1.9, 0.8], [0.3, 2.7, 0.5], [3.6, -2.2, 1.1], [-3.9, 2.4, 0.9], [-0.7, -3.4, 0.7]];
    for (const [x, z, s] of spots) {
      const g = new THREE.IcosahedronGeometry(1, 3), p = g.getAttribute('position') as THREE.BufferAttribute;
      const o = rng.range(0, 50), sx = s * rng.range(0.8, 1.3), sy = s * rng.range(0.45, 0.7), sz = s * rng.range(0.8, 1.2), yaw = rng.range(0, 6.3);
      const uvs: number[] = [];
      for (let i = 0; i < p.count; i++) {
        const v = V(p.getX(i), p.getY(i), p.getZ(i));
        const k = 1 + 0.22 * Math.sin(v.x * 2.3 + o) * Math.cos(v.z * 2.1 - o) + 0.1 * Math.sin(v.y * 5 + v.x * 4 + o) + 0.05 * Math.sin(v.z * 9 + o * 2);
        v.multiplyScalar(k).multiply(V(sx, sy, sz)).applyAxisAngle(V(0, 1, 0), yaw);
        v.add(onGround(x, z, sy * 0.45));
        p.setXYZ(i, v.x, v.y, v.z);
        uvs.push((v.x + v.y * 0.6) / 0.9, (v.z + v.y * 0.6) / 0.9);
      }
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.computeVertexNormals();
      geos.push(g);
    }
    const mat = new THREE.MeshStandardMaterial({ map: tex(rockDiffUrl, true), normalMap: tex(rockNorUrl, false), roughness: 0.9 });
    mossy(mat, 0.62, 2.6);
    const rocks = new THREE.Mesh(mergeGeometries(geos)!, mat);
    rocks.castShadow = rocks.receiveShadow = true;
    group.add(rocks);
  }

  // ---------------------------------------------------------------- trees
  const wood: THREE.BufferGeometry[] = [];
  const leaves: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  const strands: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  const eye = V(0, 0.5, 0);
  const foliage = (c: THREE.Vector3, r: number, n: number, size: number): void => {
    // nothing may hang where the camera can go
    if (c.distanceTo(eye) < 5.9 + r) return;
    for (let i = 0; i < n; i++) {
      const d = V(rng.gauss(), rng.gauss() * 0.5, rng.gauss()).multiplyScalar(r * 0.42);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.range(-0.7, 0.7), rng.range(0, 6.3), rng.range(-0.7, 0.7)));
      const s = size * rng.range(0.7, 1.3);
      leaves.push({ m: new THREE.Matrix4().compose(c.clone().add(d), q, V(s, s, s)), c: green(0.22, 0.32, 0.5, 0.07, 0.2) });
    }
  };
  const hang = (pts: THREE.Vector3[], n: number): void => {
    for (let i = 0; i < n; i++) {
      const p = pts[rng.int(pts.length)]!;
      if (p.distanceTo(eye) < 5.6) continue;
      strands.push({ m: place(p.clone().add(V(0, -0.02, 0)), rng.range(0, 6.3), rng.range(0.5, 1.3), 0, 0, rng.range(0.25, 1.1)), c: green(0.16, 0.25, 0.4, 0.2, 0.36) });
    }
  };
  const treeSpots: [number, number][] = [];
  for (let tries = 0; treeSpots.length < 26 && tries < 900; tries++) {
    const [x, z] = polar(5.9, 16);
    if (treeSpots.every(([a, b]) => Math.hypot(a - x, b - z) > 1.7)) treeSpots.push([x, z]);
  }
  for (const [x, z] of treeSpots) {
    const rho = Math.hypot(x, z), near = rho < 10;
    const H = rng.range(3.4, 5.8), R = rng.range(0.09, 0.17), base = onGround(x, z, 0.25);
    const top = base.clone().add(V(rng.range(-1.1, 1.1), H, rng.range(-1.1, 1.1)));
    const trunk = crooked(rng, base, top, 5, 0.08);
    const nL = near ? 46 : 22, sL = near ? 0.15 : 0.2;
    // wide at the foot, where the roots spread under the moss
    wood.push(limb(trunk, trunk.map((_, i) => R * (1 - 0.6 * (i / (trunk.length - 1))) * (1 + 1.1 * Math.exp(-i * 1.3))), near ? 8 : 6, 0.9, 2));
    hang(trunk.slice(3), near ? 5 : 2);
    foliage(top, 0.9, nL * 1.5, sL);
    const nb = 4 + rng.int(3);
    for (let k = 0; k < nb; k++) {
      const t = rng.range(0.3, 0.95), from = trunk[Math.floor(t * (trunk.length - 1))]!;
      const a = rng.range(0, 6.3), L = H * rng.range(0.3, 0.55) * (1.2 - 0.5 * t);
      const to = from.clone().add(V(Math.cos(a) * L, L * rng.range(0.1, 0.7), Math.sin(a) * L));
      const br = crooked(rng, from, to, 4, 0.1, 0.06), r0 = R * 0.5 * (1.1 - 0.5 * t);
      wood.push(limb(br, br.map((_, i) => r0 * (1 - 0.8 * (i / (br.length - 1))) + 0.008), near ? 6 : 4, 0.9, 1));
      hang(br, near ? 8 : 3);
      for (const u of [0.55, 0.8, 1]) foliage(br[Math.floor(u * (br.length - 1))]!, 0.8, nL, sL);
      // a twig off each branch
      const f2 = br[Math.floor(rng.range(0.35, 0.8) * (br.length - 1))]!, a2 = a + rng.range(-1.2, 1.2), L2 = L * rng.range(0.3, 0.5);
      const t2 = f2.clone().add(V(Math.cos(a2) * L2, L2 * rng.range(0.2, 0.8), Math.sin(a2) * L2));
      const tw = crooked(rng, f2, t2, 2, 0.08);
      wood.push(limb(tw, tw.map((_, i) => r0 * 0.4 * (1 - 0.7 * (i / (tw.length - 1))) + 0.006), 4, 0.9, 1));
      foliage(t2, 0.65, nL, sL);
      hang(tw, near ? 3 : 1);
    }
    // a fern or two perched in the moss on the trunk
    if (near) for (let k = 0; k < 2; k++) {
      const p = trunk[1 + rng.int(5)]!;
      ferns[2]!.push({ m: place(p.clone().add(V(rng.range(-R, R), 0, rng.range(-R, R))), rng.range(0, 6.3), rng.range(0.3, 0.5), rng.range(0.5, 1.1), rng.range(0, 6.3)), c: green(0.24, 0.32, 0.6, 0.15, 0.27) });
    }
  }
  // between the trees: thin leaning poles and saplings wrapped in moss, each with a small crown
  for (let i = 0; i < 60; i++) {
    const [x, z] = polar(5.6, 15), base = onGround(x, z, 0.15), H = rng.range(1.6, 4.2);
    const top = base.clone().add(V(rng.range(-0.35, 0.35) * H, H, rng.range(-0.35, 0.35) * H));
    const pole = crooked(rng, base, top, 3, 0.06), r = rng.range(0.018, 0.05);
    wood.push(limb(pole, pole.map((_, k) => r * (1 - 0.7 * (k / (pole.length - 1))) + 0.004), 5, 0.9, 1));
    foliage(top, 0.55, 26, 0.13);
    hang(pole.slice(2), 2);
  }
  // bushes under them
  for (let i = 0; i < 70; i++) {
    const [x, z] = polar(5.8, 16);
    foliage(onGround(x, z, -rng.range(0.15, 0.45)), rng.range(0.45, 0.75), 60, 0.12);
  }
  // a fallen log, long since taken over by moss
  {
    const a = onGround(-1.9, -1.15, -0.06), b = onGround(0.55, -1.85, -0.08);
    const log = crooked(rng, a, b, 5, 0.02);
    wood.push(limb(log, log.map((_, i) => 0.1 - 0.025 * (i / log.length) + 0.014 * Math.sin(i * 2.1) + 0.008 * Math.sin(i * 5.3)), 10, 0.9, 2));
    // ferns and sedge have taken root along it
    for (let i = 0; i < 7; i++) {
      const p = log[1 + rng.int(log.length - 2)]!.clone().add(V(0, 0.08, 0));
      ferns[rng.int(3)]!.push({ m: place(p, rng.range(0, 6.3), rng.range(0.14, 0.26), rng.range(0, 0.5), rng.range(0, 6.3)), c: green(0.24, 0.32, 0.6, 0.15, 0.27) });
    }
  }
  const barkMat = new THREE.MeshStandardMaterial({ map: tex(barkDiffUrl, true), normalMap: tex(barkNorUrl, false), roughness: 0.95 });
  mossy(barkMat, 0.6, 3.1);
  const trees = new THREE.Mesh(mergeGeometries(wood)!, barkMat);
  // (only the log is near enough to throw a shadow that could be seen; the rest stand outside the shadowed area)
  trees.castShadow = trees.receiveShadow = true;
  trees.frustumCulled = false;
  group.add(trees);
  const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide });
  sway(leafMat, 0.12, 2.1);
  group.add(instanced(leafGeometry(), leafMat, leaves));
  const strandMat = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
  sway(strandMat, 0.16, 0.9);
  group.add(instanced(strandGeometry(), strandMat, strands));
  // ferns more than a few metres out are never seen close: the same plants with half the pinnae
  const fernFar = [fernGeometry(rng, 7, 0.55, 6), fernGeometry(rng, 9, 0.8, 6), fernGeometry(rng, 6, 0.35, 6)];
  const farAway = (it: { m: THREE.Matrix4 }): boolean => Math.hypot(it.m.elements[12]!, it.m.elements[14]!) > 3.2;
  fernGeos.forEach((g, i) => {
    group.add(instanced(g, fernMat, ferns[i]!.filter((it) => !farAway(it))));
    group.add(instanced(fernFar[i]!, fernMat, ferns[i]!.filter(farAway)));
  });

  // ---------------------------------------------------------------- the shrub the plant climbs
  const supportParts: THREE.Object3D[] = [];
  {
    const geos: THREE.BufferGeometry[] = [], tips: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    for (const s of supportShape()) {
      const pts = s.pts.map((p) => V(p[0], p[1], p[2]));
      geos.push(limb(pts, s.r, 8, 6, 1));
      // each stem and twig ends in a small spray of leaves, above where the plant climbs
      const end = pts[pts.length - 1]!, dir = end.clone().sub(pts[pts.length - 2]!).normalize();
      for (let i = 0; i < 8; i++) {
        const q = new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), dir.clone().add(V(rng.range(-0.8, 0.8), rng.range(-0.2, 0.7), rng.range(-0.8, 0.8))).normalize());
        const sz = rng.range(0.03, 0.05);
        tips.push({ m: new THREE.Matrix4().compose(end.clone().addScaledVector(dir, -0.012 * i), q, V(sz, sz, sz)), c: green(0.2, 0.3, 0.5, 0.12, 0.24) });
      }
    }
    const mat = new THREE.MeshStandardMaterial({ map: tex(barkDiffUrl, true), normalMap: tex(barkNorUrl, false), roughness: 0.9, color: 0x9a8f80 });
    mossy(mat, 0.3, 30);
    const shrub = new THREE.Mesh(mergeGeometries(geos)!, mat);
    shrub.castShadow = shrub.receiveShadow = true;
    group.add(shrub);
    supportParts.push(shrub);
    const tipMat = new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide });
    sway(tipMat, 0.004, 2.4);
    const sprays = instanced(leafGeometry(), tipMat, tips, true);
    group.add(sprays);
    supportParts.push(sprays);
  }

  return {
    group,
    sky,
    setSupport(on: boolean): void {
      for (const o of supportParts) o.visible = on;
    },
    update(time: number, w: number): void {
      wind.uTime.value = time;
      wind.uWind.value = w;
    },
  };
}
