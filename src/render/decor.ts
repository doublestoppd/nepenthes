// Homely furnishings round the plant: curtains, a string of fairy lights, a cat asleep on the window sill, books with a
// mug and a candle, a rug, a few framed prints. Everything static is merged into one vertex-coloured mesh; the cat is a
// second (it breathes) and all the small lights are one additive mesh, so the whole lot costs three draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD } from '../engine/world';

const W = WORLD;

export interface Decor {
  group: THREE.Group;
  /** 0 = the fairy lights and the candle are out, 1 = lit */
  glow: { value: number };
}

/** Give a geometry one colour, optionally shaded per vertex (the function returns a brightness factor). */
function paint(g: THREE.BufferGeometry, hex: number, shade?: (p: THREE.Vector3) => number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  const pos = out.getAttribute('position');
  const c = new THREE.Color(hex), col = new Float32Array(pos.count * 3), p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const k = shade ? shade(p.fromBufferAttribute(pos, i)) : 1;
    col[i * 3] = c.r * k;
    col[i * 3 + 1] = c.g * k;
    col[i * 3 + 2] = c.b * k;
  }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!out.getAttribute('uv')) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}
function ball(rx: number, ry: number, rz: number, x: number, y: number, z: number, seg = 20): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.7)));
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return g;
}
function boxAt(w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}
function tube(pts: THREE.Vector3[], r: number, segs: number, sides = 6): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs, r, sides, false);
}

/** One gathered curtain, swept back to a tie at the side of the window. side is -1 (left) or 1. */
function curtain(side: number, top: number, bottom: number): THREE.BufferGeometry {
  const NU = 44, NV = 56, tieY = 0.16;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const base = new THREE.Color(0xf3e6cf);
  for (let j = 0; j <= NV; j++) {
    const y = top - (j / NV) * (top - bottom);
    let xi: number, xo: number;
    if (y >= tieY) {
      const s = (y - tieY) / (top - tieY);
      xi = THREE.MathUtils.lerp(0.86, 0.5, Math.pow(s, 1.7));
      xo = THREE.MathUtils.lerp(0.99, 1.16, Math.pow(s, 0.7));
    } else {
      const s = Math.pow((tieY - y) / (tieY - bottom), 0.55);
      xi = 0.86 - 0.1 * s;
      xo = 0.99 + 0.12 * s;
    }
    // folds are deepest where the cloth is gathered tightest
    const tight = 1 - (xo - xi) / 0.66;
    for (let i = 0; i <= NU; i++) {
      const u = i / NU;
      const f = Math.sin(u * Math.PI * 2 * 6.5 + 0.7 * Math.sin(y * 3.1 + side)) + 0.35 * Math.sin(u * 41 + y * 2.0);
      const belly = y >= tieY ? 0.035 * Math.sin(Math.PI * Math.min(1, (y - tieY) / (top - tieY))) * (1 - u) : 0;
      pos.push(side * (xi + (xo - xi) * u), y, W.wallZ + 0.085 + belly + (0.012 + 0.016 * tight) * f);
      const k = 0.8 + 0.2 * (0.5 + 0.5 * f / 1.35);
      col.push(base.r * k, base.g * k, base.b * k);
    }
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
    if (side > 0) idx.push(a, c, b, b, c, d);
    else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const out = g.toNonIndexed();
  out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.getAttribute('position').count * 2), 2));
  return out;
}

/** A cat curled up asleep, head to the right, lying on y = 0 with its middle at the origin. About 0.33 m long. */
function buildCat(): THREE.BufferGeometry {
  const fur = 0xd98b3e, cream = 0xf6e3c6, dark = 0x3a2416, pink = 0xe79a93;
  // tabby bands across the back, fading out toward the belly
  const tabby = (p: THREE.Vector3): number => 1 - 0.3 * Math.max(0, Math.sin(p.x * 95 + 6 * p.z)) * THREE.MathUtils.smoothstep(p.y, 0.05, 0.11);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(ball(0.15, 0.072, 0.088, -0.015, 0.07, 0, 32), fur, tabby));
  parts.push(paint(ball(0.085, 0.07, 0.086, -0.085, 0.074, -0.004, 24), fur, tabby)); // haunch
  parts.push(paint(ball(0.06, 0.035, 0.06, 0.07, 0.04, 0.03, 16), cream)); // chest
  // head, resting on the paws
  const hx = 0.128, hy = 0.066, hz = 0.036;
  parts.push(paint(ball(0.054, 0.046, 0.05, hx, hy, hz, 24), fur, (p) => 1 - 0.25 * Math.max(0, Math.sin(p.z * 150)) * THREE.MathUtils.smoothstep(p.y, hy + 0.015, hy + 0.04)));
  parts.push(paint(ball(0.027, 0.02, 0.022, hx + 0.012, hy - 0.016, hz + 0.036, 14), cream)); // muzzle
  parts.push(paint(ball(0.0055, 0.004, 0.004, hx + 0.014, hy - 0.007, hz + 0.057, 8), pink)); // nose
  for (const s of [-1, 1]) {
    const ear = new THREE.ConeGeometry(0.02, 0.036, 10);
    ear.scale(1, 1, 0.55);
    ear.rotateZ(-s * 0.32);
    ear.translate(hx + s * 0.03, hy + 0.05, hz + 0.004);
    parts.push(paint(ear, fur));
    const inner = new THREE.ConeGeometry(0.011, 0.022, 8);
    inner.scale(1, 1, 0.3);
    inner.rotateZ(-s * 0.32);
    inner.translate(hx + s * 0.03, hy + 0.045, hz + 0.011);
    parts.push(paint(inner, pink));
    // a closed eye: a little downward curve
    const ex = hx + 0.012 + s * 0.021, ey = hy + 0.004, ez = hz + 0.045 - (s > 0 ? 0.004 : 0);
    parts.push(paint(tube([new THREE.Vector3(ex - 0.009, ey + 0.002, ez - 0.002), new THREE.Vector3(ex, ey - 0.003, ez + 0.002), new THREE.Vector3(ex + 0.009, ey + 0.002, ez - 0.002)], 0.0016, 8, 5), dark));
    // front paws tucked under the chin
    parts.push(paint(ball(0.03, 0.016, 0.02, hx - 0.01 + s * 0.022, 0.016, hz + 0.045, 12), cream));
  }
  // tail: round the front of the body, its tip hanging over the edge of the sill
  const tail = [new THREE.Vector3(-0.15, 0.05, 0.01), new THREE.Vector3(-0.165, 0.03, 0.06), new THREE.Vector3(-0.12, 0.022, 0.095), new THREE.Vector3(-0.05, 0.02, 0.104), new THREE.Vector3(0.01, 0.016, 0.108), new THREE.Vector3(0.04, -0.012, 0.116), new THREE.Vector3(0.048, -0.05, 0.114)];
  parts.push(paint(tube(tail, 0.017, 40, 10), fur, (p) => (p.y < -0.03 ? 1.25 : 1 - 0.28 * Math.max(0, Math.sin(p.x * 120)))));
  parts.push(paint(ball(0.017, 0.02, 0.017, 0.048, -0.052, 0.114, 10), cream));
  return mergeGeometries(parts, false);
}

function framed(x: number, y: number, w: number, h: number, sprig: number, leafHex: number): THREE.BufferGeometry[] {
  const z = W.wallZ, out: THREE.BufferGeometry[] = [];
  out.push(paint(boxAt(w, h, 0.022, x, y, z + 0.011), 0xb98a5a));
  out.push(paint(boxAt(w - 0.045, h - 0.045, 0.004, x, y, z + 0.022), 0xf7f0e2));
  out.push(paint(boxAt(0.005, h * 0.5, 0.002, x, y - h * 0.05, z + 0.0255), 0x55683a));
  for (let i = 0; i < sprig; i++) {
    const s = i % 2 ? 1 : -1, t = (i + 0.5) / sprig;
    const leaf = new THREE.CircleGeometry(1, 14);
    leaf.scale(w * 0.15 * (1.1 - 0.5 * t), w * 0.06, 1);
    leaf.translate(w * 0.15 * (1.1 - 0.5 * t), 0, 0);
    leaf.rotateZ(s > 0 ? 0.6 : Math.PI - 0.6);
    leaf.translate(x, y - h * 0.26 + h * 0.46 * t, z + 0.026);
    out.push(paint(leaf, leafHex));
  }
  return out;
}

export function buildDecor(sillY: number, sillFrontZ: number): Decor {
  const group = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [];
  const top = W.ceilingY - 0.085, floor = W.floorY;

  // curtains on a brass rod, tied back
  for (const s of [-1, 1]) {
    parts.push(curtain(s, top, floor + 0.04));
    parts.push(paint(new THREE.TorusGeometry(0.07, 0.012, 8, 20).rotateX(Math.PI / 2).scale(1, 1, 0.45).translate(s * 0.925, 0.16, W.wallZ + 0.09), 0xc98f86));
    parts.push(paint(ball(0.022, 0.022, 0.022, s * 1.24, top + 0.005, W.wallZ + 0.085, 12), 0xb08d4f));
  }
  const rod = new THREE.CylinderGeometry(0.009, 0.009, 2.46, 10).rotateZ(Math.PI / 2).translate(0, top + 0.005, W.wallZ + 0.085);
  parts.push(paint(rod, 0xb08d4f));

  // fairy lights: three swags across the window behind the plant
  const bulbs: THREE.Vector3[] = [];
  const hooks = [-0.76, -0.26, 0.26, 0.76], lz = W.wallZ + 0.03, ly = 1.02;
  for (let h = 0; h + 1 < hooks.length; h++) {
    const a = hooks[h]!, b = hooks[h + 1]!, sag = h === 1 ? 0.15 : 0.11, pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      pts.push(new THREE.Vector3(a + (b - a) * u, ly - sag * 4 * u * (1 - u), lz));
    }
    parts.push(paint(tube(pts, 0.0022, 28, 5), 0x2c3324));
    for (let i = 1; i < 14; i += 2) bulbs.push(pts[i]!.clone().add(new THREE.Vector3(0, -0.012, 0.004)));
  }
  for (const b of bulbs) parts.push(paint(ball(0.0075, 0.0095, 0.0075, b.x, b.y, b.z, 8), 0xf4e3bd));

  // on the sill, right: books, a mug and a candle in a jar
  const sy = sillY, bz = sillFrontZ - 0.085;
  const books: [number, number, number, number, number][] = [[0.19, 0.03, 0xb7766b, 0.06, 0], [0.175, 0.026, 0x7f9272, -0.09, 0.006], [0.16, 0.032, 0xd3a94e, 0.12, -0.004]];
  let by = sy;
  for (const [w, h, hex, ry, dx] of books) {
    parts.push(paint(boxAt(w, h, 0.125, 0.47 + dx, by + h / 2, bz, ry), hex));
    parts.push(paint(boxAt(w - 0.012, h - 0.008, 0.127, 0.47 + dx + 0.004, by + h / 2, bz + 0.001, ry), 0xf3ead8));
    by += h;
  }
  const mug = new THREE.CylinderGeometry(0.031, 0.027, 0.062, 20).translate(0.455, by + 0.031, bz);
  parts.push(paint(mug, 0xf4ede0, (p) => (p.y > by + 0.02 && p.y < by + 0.032 ? 0.72 : 1)));
  parts.push(paint(new THREE.CylinderGeometry(0.027, 0.027, 0.002, 16).translate(0.455, by + 0.06, bz), 0x5a3822));
  parts.push(paint(new THREE.TorusGeometry(0.018, 0.0055, 8, 16).translate(0.455 + 0.034, by + 0.031, bz), 0xf4ede0));
  const candle = new THREE.Vector3(0.635, sy + 0.062, bz + 0.01);
  parts.push(paint(new THREE.CylinderGeometry(0.03, 0.028, 0.052, 18).translate(candle.x, sy + 0.026, candle.z), 0xe9c98f));
  parts.push(paint(new THREE.CylinderGeometry(0.031, 0.031, 0.006, 18).translate(candle.x, sy + 0.052, candle.z), 0xf6ecd6));
  parts.push(paint(new THREE.CylinderGeometry(0.001, 0.001, 0.008, 4).translate(candle.x, sy + 0.058, candle.z), 0x2a2018));

  // an oval braided rug under the stand
  const bands = [0xe9dcc3, 0xc98f86, 0xe9dcc3, 0x8fa083, 0xe9dcc3, 0xd7b46a, 0xe9dcc3];
  for (let i = 0; i < bands.length; i++) {
    const r0 = (i / bands.length) * 1, r1 = ((i + 1) / bands.length) * 1;
    const ring = (i === 0 ? new THREE.CircleGeometry(r1, 56) : new THREE.RingGeometry(r0, r1, 56, 1)).rotateX(-Math.PI / 2).scale(1.02, 1, 0.6).translate(0, floor + 0.006 - i * 0.0004, 0.2);
    parts.push(paint(ring, bands[i]!, (p) => 0.9 + 0.1 * Math.sin(Math.atan2((p.z - 0.2) / 0.6, p.x) * 46)));
  }

  // framed botanical prints either side (seen on wide screens)
  parts.push(...framed(-1.62, 0.95, 0.34, 0.44, 6, 0x6f8754), ...framed(-1.6, 0.38, 0.26, 0.26, 4, 0xb7766b), ...framed(1.6, 0.8, 0.3, 0.4, 5, 0x6f8754), ...framed(1.95, 0.55, 0.22, 0.28, 4, 0xd3a94e));

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(mergeGeometries(parts, false), mat);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);

  // the cat, asleep on the left of the sill; it breathes
  const cat = new THREE.Mesh(buildCat(), mat);
  cat.position.set(-0.55, sillY, sillFrontZ - 0.105);
  cat.castShadow = cat.receiveShadow = true;
  cat.onBeforeRender = () => {
    const t = performance.now() / 1000;
    cat.scale.set(1, 1 + 0.028 * Math.sin(t * 1.55), 1 + 0.012 * Math.sin(t * 1.55));
  };
  group.add(cat);

  // every small light is a camera-facing disc in one additive mesh (the camera never orbits)
  const glow = { value: 0 }, time = { value: 0 };
  const gp: number[] = [], gu: number[] = [], gk: number[] = [], gi: number[] = [];
  const disc = (c: THREE.Vector3, r: number, kind: number, phase: number): void => {
    const n = gp.length / 3;
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      gp.push(c.x + dx * r, c.y + dy * r, c.z);
      gu.push(dx, dy);
      gk.push(kind, phase);
    }
    gi.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  bulbs.forEach((b, i) => disc(new THREE.Vector3(b.x, b.y, b.z + 0.01), 0.075, 0, i * 2.4));
  disc(new THREE.Vector3(candle.x, candle.y + 0.012, candle.z + 0.002), 0.11, 1, 1.7);
  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
  gg.setAttribute('uv', new THREE.Float32BufferAttribute(gu, 2));
  gg.setAttribute('aKind', new THREE.Float32BufferAttribute(gk, 2));
  gg.setIndex(gi);
  const lights = new THREE.Mesh(gg, new THREE.ShaderMaterial({
    uniforms: { uOn: glow, uTime: time },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec2 aKind;
      varying vec2 vUv; varying vec2 vKind;
      void main() { vUv = uv; vKind = aKind; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uOn; uniform float uTime;
      varying vec2 vUv; varying vec2 vKind;
      void main() {
        float d = length(vUv);
        float lit;
        vec3 col;
        if (vKind.x < 0.5) {
          // a fairy light: a small hot bulb in a wide soft halo, breathing very slightly
          lit = uOn * (0.9 + 0.1 * sin(uTime * 1.3 + vKind.y));
          col = vec3(1.0, 0.72, 0.36) * (3.2 * smoothstep(0.13, 0.03, d) + 0.5 * exp(-d * d * 7.0));
        } else {
          // a candle flame: a tall teardrop that wavers
          float fl = 0.85 + 0.1 * sin(uTime * 9.0) + 0.06 * sin(uTime * 23.0 + 1.0);
          vec2 q = vec2(vUv.x * 9.0 + 0.3 * sin(uTime * 6.0) * max(0.0, vUv.y), (vUv.y - 0.14) * 4.6);
          float flame = smoothstep(1.0, 0.35, length(q) + 0.4 * q.y);
          lit = uOn * fl;
          col = vec3(1.0, 0.62, 0.22) * (4.0 * flame + 0.42 * exp(-d * d * 6.0));
        }
        float edge = 1.0 - smoothstep(0.8, 1.0, d);
        gl_FragColor = vec4(col * lit * edge, 1.0);
      }`,
  }));
  lights.renderOrder = 5;
  lights.onBeforeRender = () => { time.value = (performance.now() / 1000) % 1000; };
  group.add(lights);
  return { group, glow };
}
