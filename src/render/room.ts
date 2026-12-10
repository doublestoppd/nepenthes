// The room: walls with an arched window, wooden floor, iron plant stand with a
// trellis back, terracotta pot, pendant lamp. Static geometry, merged per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD, potRadiusAt, trellisBars } from '../engine/world';
import { buildDecor } from './decor';
import floorDiffUrl from '../assets/floor_diff.jpg?url';
import floorNorUrl from '../assets/floor_nor.jpg?url';
import floorArmUrl from '../assets/floor_arm.jpg?url';
import wallNorUrl from '../assets/wall_nor.jpg?url';
import wallArmUrl from '../assets/wall_arm.jpg?url';

const W = WORLD;
const NOISE = 'float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nfloat tn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y); }\nfloat gH; float gR;\nvec3 bumpN(vec3 N, vec3 vp, float h) { vec3 dpx = dFdx(vp), dpy = dFdy(vp); float dhx = dFdx(h), dhy = dFdy(h); vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1); return normalize(abs(det) * N - sign(det) * (dhx * r1 + dhy * r2)); }';
export const WINDOW = { halfW: 0.78, sill: -0.38, spring: 0.98, z: W.wallZ };

function bar(a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 8): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), sides, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}
/** A flat spiral scroll in the plane spanned by u and v, as a thin tube. */
function scroll(c: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, size: number, turns: number, r: number, flip = 1): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const n = 40;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const ang = t * turns * Math.PI * 2 * flip;
    const rad = size * (1 - 0.82 * t);
    pts.push(c.clone().addScaledVector(u, Math.cos(ang) * rad).addScaledVector(v, Math.sin(ang) * rad));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, r, 6, false);
}

function buildStand(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const hw = W.shelfHalfW, leg = 0.009;
  // trellis back: exactly the bars the plant climbs
  for (const b of trellisBars()) parts.push(bar(V(...b.a), V(...b.b), b.r));
  // three tiers stepping forward and down
  const tiers = [
    { y: W.shelfY, back: W.shelfBack, front: W.shelfFront },
    { y: W.shelfY - 0.36, back: W.shelfBack, front: W.shelfFront + 0.13 },
    { y: W.shelfY - 0.68, back: W.shelfBack, front: W.shelfFront + 0.26 },
  ];
  for (const t of tiers) {
    const depth = t.front - t.back, zc = (t.front + t.back) / 2;
    parts.push(box(hw * 2, 0.006, depth, 0, t.y - 0.003, zc)); // plate
    // rim rail
    for (const sx of [-1, 1]) parts.push(bar(V(sx * hw, t.y - 0.012, t.back), V(sx * hw, t.y - 0.012, t.front), 0.007));
    parts.push(bar(V(-hw, t.y - 0.012, t.front), V(hw, t.y - 0.012, t.front), 0.007));
    parts.push(bar(V(-hw, t.y - 0.012, t.back), V(hw, t.y - 0.012, t.back), 0.007));
    // low gallery rail at the sides
    for (const sx of [-1, 1]) {
      parts.push(bar(V(sx * hw, t.y + 0.035, t.back), V(sx * hw, t.y + 0.035, t.front), 0.004));
      parts.push(bar(V(sx * hw, t.y, t.front), V(sx * hw, t.y + 0.035, t.front), 0.004));
    }
    // front legs for this tier, and scroll brackets under the shelf
    for (const sx of [-1, 1]) {
      parts.push(bar(V(sx * hw, W.floorY, t.front), V(sx * hw, t.y, t.front), leg));
      parts.push(scroll(V(sx * (hw - 0.001), t.y - 0.07, t.front - 0.065), V(0, 0, 1), V(0, 1, 0), 0.052, 1.6, 0.0042, sx));
      parts.push(scroll(V(sx * (hw - 0.075), t.y - 0.062, t.front), V(sx, 0, 0), V(0, 1, 0), 0.05, 1.6, 0.0042, 1));
    }
  }
  // back legs run from the floor up into the trellis; side stretchers tie the tiers
  for (const sx of [-1, 1]) {
    parts.push(bar(V(sx * hw, W.floorY, W.shelfBack), V(sx * hw, W.shelfY, W.shelfBack), leg));
    parts.push(bar(V(sx * W.trellisHalfW, W.shelfY, W.trellisZ), V(sx * hw, W.shelfY - 0.02, W.shelfBack), 0.006));
    parts.push(bar(V(sx * hw, W.floorY + 0.06, W.shelfBack), V(sx * hw, W.floorY + 0.06, tiers[2]!.front), 0.006));
    // feet
    for (const z of [W.shelfBack, tiers[0]!.front, tiers[1]!.front, tiers[2]!.front]) {
      const f = new THREE.SphereGeometry(0.014, 10, 8);
      f.scale(1, 0.6, 1);
      f.translate(sx * hw, W.floorY + 0.008, z);
      parts.push(f);
    }
  }
  parts.push(bar(V(-hw, W.floorY + 0.06, W.shelfBack), V(hw, W.floorY + 0.06, W.shelfBack), 0.006));
  // ornament: scrolls in the arch and a finial
  const z = W.trellisZ;
  for (const sx of [-1, 1]) {
    parts.push(scroll(V(sx * 0.062, W.trellisSpringY + 0.075, z), V(sx, 0, 0), V(0, 1, 0), 0.05, 1.7, 0.004, 1));
    parts.push(scroll(V(sx * 0.178, W.trellisSpringY + 0.05, z), V(-sx, 0, 0), V(0, 1, 0), 0.04, 1.7, 0.004, 1));
  }
  const fin = new THREE.SphereGeometry(0.014, 12, 10);
  fin.translate(0, W.trellisTopY + 0.03, z);
  parts.push(fin, bar(V(0, W.trellisTopY, z), V(0, W.trellisTopY + 0.02, z), 0.005));
  const cleaned = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    g.deleteAttribute('uv');
    return g;
  });
  const merged = mergeGeometries(cleaned, false);
  for (const p of parts) p.dispose();
  return merged;
}

function buildPot(): { pot: THREE.BufferGeometry; soil: THREE.BufferGeometry } {
  const rimY = W.potRimY, botY = rimY - W.potH;
  const pts: THREE.Vector2[] = [];
  const P = (r: number, y: number) => pts.push(new THREE.Vector2(r, y));
  // outside, bottom to rim (with a rolled lip), then down the inside to the soil
  // the pot stands on the floor of the saucer: its wall carries on down, at the same taper, the few millimetres below
  // the height the growth engine uses for it
  const footY = W.shelfY + 0.008, footR = W.potBotR - ((W.potTopR - W.potBotR) / W.potH) * (botY - footY);
  P(0.001, footY);
  P(footR - 0.004, footY);
  P(footR, footY + 0.004);
  P(potRadiusAt(rimY - 0.03), rimY - 0.03);
  P(W.potTopR + W.potLip - 0.002, rimY - 0.028);
  P(W.potTopR + W.potLip, rimY - 0.022);
  P(W.potTopR + W.potLip, rimY - 0.004);
  P(W.potTopR + W.potLip - 0.003, rimY);
  P(W.potTopR - W.potWall + 0.002, rimY);
  P(W.potTopR - W.potWall, rimY - 0.004);
  P(W.potTopR - W.potWall - 0.001, W.soilY - 0.004);
  const pot = new THREE.LatheGeometry(pts, 64);
  // saucer
  const sp: THREE.Vector2[] = [];
  sp.push(new THREE.Vector2(0.001, W.shelfY + 0.001), new THREE.Vector2(W.saucerR - 0.012, W.shelfY + 0.001), new THREE.Vector2(W.saucerR, W.shelfY + W.saucerH), new THREE.Vector2(W.saucerR - 0.007, W.shelfY + W.saucerH), new THREE.Vector2(W.saucerR - 0.017, W.shelfY + 0.008), new THREE.Vector2(0.001, W.shelfY + 0.008));
  const saucer = new THREE.LatheGeometry(sp, 64);
  const potAll = mergeGeometries([pot, saucer], false);
  // soil: a slightly lumpy disc
  const soil = new THREE.CircleGeometry(W.potTopR - W.potWall, 48, 0, Math.PI * 2);
  soil.rotateX(-Math.PI / 2);
  const sg = new THREE.PlaneGeometry(0.27, 0.27, 36, 36);
  sg.rotateX(-Math.PI / 2);
  const pos = sg.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const r = Math.hypot(x, z), R = W.potTopR - W.potWall;
    const k = R / 0.135;
    // squash the square grid onto the disc
    const m = Math.max(Math.abs(x), Math.abs(z)) || 1e-6;
    const s = r > 0 ? (m / r) * k : 0;
    const nx = x * s, nz = z * s;
    const h = 0.0035 * (Math.sin(nx * 140 + 1.3) * Math.cos(nz * 120 + 0.4) + 0.6 * Math.sin(nx * 310 + nz * 270));
    pos.setXYZ(i, nx, W.soilY - 0.002 + h * (1 - Math.pow(Math.hypot(nx, nz) / R, 4)), nz);
  }
  sg.computeVertexNormals();
  soil.dispose();
  return { pot: potAll, soil: sg };
}

/** Wall material patch: nothing fancy, a little painted-plaster mottling. */
function floorMaterial(uniforms: RoomUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
varying vec3 vWPos;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec4 uWin; uniform float uWinZ;
float fh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), f.x), f.y); }
// 1 inside a glass pane of the arched window, 0 on wall or glazing bars
float windowMask(vec2 p) {
  float hw = uWin.x, sill = uWin.y, spring = uWin.z;
  float soft = 0.02;
  float inside = smoothstep(hw + soft, hw - soft, abs(p.x)) * smoothstep(sill - soft, sill + soft, p.y);
  if (p.y > spring) inside *= smoothstep(hw + soft, hw - soft, length(vec2(p.x, p.y - spring)));
  float bars = 1.0;
  float bx = abs(fract(p.x / (hw * 0.5) + 0.5) - 0.5) * (hw * 0.5);
  bars *= smoothstep(0.012, 0.03, bx);
  if (p.y < spring) { float by = abs(fract((p.y - sill) / ((spring - sill) / 3.0) + 0.5) - 0.5) * ((spring - sill) / 3.0); bars *= smoothstep(0.012, 0.03, by); }
  else { bars *= smoothstep(0.012, 0.03, abs(length(vec2(p.x, p.y - spring)) - hw * 0.5)); bars *= smoothstep(0.012, 0.03, abs(p.y - spring)); }
  return inside * bars;
}
float gSun;`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
{
  // planks run toward the viewer
#ifndef USE_MAP
  float pw = 0.14;
  float px = vWPos.x / pw;
  float id = floor(px);
  float fx = fract(px);
  float len = 1.1 + 0.6 * fh(vec2(id, 3.0));
  float pz = (vWPos.z + fh(vec2(id, 9.0)) * 3.0) / len;
  float jid = floor(pz);
  float tone = fh(vec2(id, jid));
  vec2 gp = vec2(vWPos.x * 26.0 + tone * 40.0, vWPos.z * 2.2);
  float grain = fn(gp + 2.0 * fn(gp * 0.5)) * 0.6 + fn(gp * vec2(3.0, 1.0)) * 0.4;
  vec3 wood = mix(vec3(0.30, 0.17, 0.085), vec3(0.47, 0.29, 0.15), tone * 0.7 + grain * 0.3);
  wood *= 0.85 + 0.3 * grain;
  float gapx = smoothstep(0.0, 0.012, fx) * smoothstep(1.0, 0.988, fx);
  float fz = fract(pz);
  float gapz = smoothstep(0.0, 0.004, fz) * smoothstep(1.0, 0.996, fz);
  wood *= mix(0.35, 1.0, gapx * gapz);
  diffuseColor.rgb = wood;
#endif
  // sunlight through the window, projected along the sun direction
  gSun = 0.0;
  if (uSunDir.z < -0.02 && uSunDir.y > 0.02) {
    float tt = (uWinZ - vWPos.z) / uSunDir.z;
    vec3 hit = vWPos + uSunDir * tt;
    gSun = windowMask(hit.xy) * clamp(uSunDir.y * 3.0, 0.0, 1.0);
  }
}`,
      )
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * gSun * max(uSunDir.y, 0.0) * 0.32;');
  };
  return m;
}

/**
 * Scanned surfaces (Poly Haven, CC0; see src/assets/CREDITS.md): an oak floor and the fine relief of a painted wall.
 * They arrive after the first frame; until then, or if they never arrive, the floor keeps its drawn planks and the
 * wall is flat paint.
 */
function loadSurfaces(floor: THREE.MeshStandardMaterial, wall: THREE.MeshStandardMaterial, floorSize: [number, number], maxAniso: number): void {
  const loader = new THREE.TextureLoader();
  const tex = (url: string, rx: number, ry: number, srgb: boolean, done: (t: THREE.Texture) => void): void => {
    loader.load(url, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = Math.min(4, maxAniso);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      done(t);
    });
  };
  // the oak scan covers 1.7 m; boards run toward the viewer
  const fx = floorSize[0] / 1.7, fy = floorSize[1] / 1.7;
  tex(floorDiffUrl, fx, fy, true, (t) => { floor.map = t; floor.color.setRGB(1.12, 0.98, 0.86); floor.needsUpdate = true; });
  tex(floorNorUrl, fx, fy, false, (t) => { floor.normalMap = t; floor.normalScale.set(0.8, 0.8); floor.needsUpdate = true; });
  tex(floorArmUrl, fx, fy, false, (t) => { floor.roughnessMap = t; floor.roughness = 1; floor.needsUpdate = true; });
  // the wall scan covers 3 m; wall texture coordinates are in metres
  tex(wallNorUrl, 1 / 3, 1 / 3, false, (t) => { wall.normalMap = t; wall.normalScale.set(0.45, 0.45); wall.needsUpdate = true; });
  tex(wallArmUrl, 1 / 3, 1 / 3, false, (t) => { wall.roughnessMap = t; wall.roughness = 1; wall.needsUpdate = true; });
}

export interface RoomUniforms {
  uSunDir: { value: THREE.Vector3 };
  uSunCol: { value: THREE.Color };
  uWin: { value: THREE.Vector4 };
  uWinZ: { value: number };
}

export interface SkyUniforms {
  uTop: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  uGround: { value: THREE.Color };
  uSunPos: { value: THREE.Vector2 };
  uSunGlow: { value: THREE.Color };
  uNight: { value: number };
  uTime: { value: number };
}

const f3 = (x: number): string => x.toFixed(4);
const GLASS_DIMS: Record<string, string> = {
  HW: f3(WINDOW.halfW),
  SILL: f3(WINDOW.sill),
  SPRING: f3(WINDOW.spring),
  PH: f3((WINDOW.spring - WINDOW.sill) / 3),
  CY: f3((WINDOW.sill + WINDOW.spring + WINDOW.halfW) / 2),
};

function skyMaterial(u: SkyUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: u as unknown as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
varying vec2 vP;
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec2 uSunPos; uniform vec3 uSunGlow; uniform float uNight; uniform float uTime;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vP;
  float y = p.y;
  vec3 col = mix(uHorizon, uTop, smoothstep(-0.2, 3.2, y));
  // soft clouds
  float c = n(p * vec2(0.5, 1.2) + 3.0) * 0.6 + n(p * vec2(1.1, 2.6)) * 0.4;
  col = mix(col, mix(uHorizon, vec3(1.0), 0.5) * (1.0 - 0.75 * uNight), smoothstep(0.55, 0.85, c) * smoothstep(0.2, 1.6, y) * 0.5);
  // sun or moon glow
  float d = length(p - uSunPos);
  col += uSunGlow * (exp(-d * d * 1.2) * 0.9 + exp(-d * d * 40.0) * 2.5);
  // stars
  vec2 sg = p * 34.0, sp = floor(sg);
  vec2 so = fract(sg) - 0.5 - (vec2(h(sp + 3.1), h(sp + 7.7)) - 0.5) * 0.6;
  float st = step(0.93, h(sp)) * smoothstep(0.012, 0.0, dot(so, so)) * uNight * smoothstep(0.2, 1.4, y);
  col += vec3(st) * (0.4 + 0.6 * h(sp + 1.3));
  // Beyond the glass: a garden far out of focus, lit by the same sun as the room. Three depths of foliage, each a
  // soft mass with no edges; the light on them falls off away from the sun and comes through the gaps as haze.
  float day = 1.0 - uNight;
  float sunward = exp(-d * 0.55);
  vec3 lit = uSunGlow * (0.25 + 1.1 * sunward) * day;
  float canopy = 1.9 - 1.3 * n(vec2(p.x * 0.45 + 4.0, 0.3)) - 0.5 * n(vec2(p.x * 1.4, 2.0));
  float far = smoothstep(canopy + 0.5, canopy - 0.3, y - 0.9 + 1.2 * n(p * 0.8 + 11.0));
  // distant trees: pale and blue with the air between, darker in their depths
  vec3 farCol = mix(uGround, uHorizon, 0.42) * (0.55 + 0.6 * n(p * 1.7 + 3.0)) + lit * uGround * 0.5 * n(p * 1.1 + 31.0);
  col = mix(col, farCol * 0.8, far * 0.92);
  // middle distance: shrubs, with trunks and stems as faint upright bands
  vec2 mp = p + vec2(uTime * 0.008, 0.0);
  float mid = n(mp * 1.3) * 0.55 + n(mp * 2.9 + 5.0) * 0.45;
  float midMask = smoothstep(0.34, 0.6, mid + 0.4 * smoothstep(1.8, -0.6, y) - 0.06);
  float sunPatch = smoothstep(0.35, 0.8, n(mp * 2.2 + 17.0));
  vec3 midCol = uGround * mix(vec3(0.28, 0.46, 0.3), vec3(1.0, 1.25, 0.6), sunPatch * (0.35 + 0.65 * sunward)) * (0.65 + 0.6 * n(mp * 4.3));
  midCol += lit * uGround * 0.9 * sunPatch * smoothstep(0.45, 0.8, n(mp * 5.1 + 2.0));
  float trunk = smoothstep(0.72, 0.9, n(vec2(p.x * 3.4 + 0.25 * n(vec2(p.y * 1.3, 4.0)), 9.0))) * smoothstep(1.7, 0.2, y) * 0.45;
  midCol *= 1.0 - trunk;
  col = mix(col, midCol, midMask);
  // near leaves: a few large dark shapes at the edges, rim-lit on the sun's side
  float nn = n(p * vec2(0.9, 0.7) + 23.0) + 0.3 * smoothstep(0.9, 1.9, abs(p.x)) - 0.25 * smoothstep(-0.5, 1.5, y);
  float nearM = smoothstep(0.55, 0.72, nn);
  vec3 nearCol = uGround * vec3(0.36, 0.56, 0.32) * (0.6 + 0.5 * n(p * 3.0)) + lit * uGround * 1.4 * (nearM - smoothstep(0.62, 0.8, nn));
  col = mix(col, nearCol, nearM * 0.82);
  // haze between the layers, brightest toward the sun, in slow broad shafts
  float shaft = n(vec2((p.x - uSunPos.x) * 2.2 + (p.y - uSunPos.y) * 1.1, 0.5 + uTime * 0.02));
  col += uSunGlow * (0.1 * sunward + smoothstep(0.45, 0.9, shaft) * 0.3 * smoothstep(3.0, 0.3, d)) * day;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    depthWrite: true,
  });
}

export interface Room {
  group: THREE.Group;
  lamp: THREE.Group;
  lampGlow: THREE.MeshStandardMaterial;
  bulb: THREE.MeshBasicMaterial;
  wallMat: THREE.MeshStandardMaterial;
  /** candle: 0 = out, 1 = lit */
  glow: { value: number };
  roomUniforms: RoomUniforms;
  sky: SkyUniforms;
  /** world position of the lamp's light source at rest */
  lampPos: THREE.Vector3;
}

export function buildRoom(maxAniso = 1): Room {
  const group = new THREE.Group();
  const roomUniforms: RoomUniforms = {
    uSunDir: { value: new THREE.Vector3(0.2, 0.6, -0.8).normalize() },
    uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
    uWin: { value: new THREE.Vector4(WINDOW.halfW, WINDOW.sill, WINDOW.spring, 0) },
    uWinZ: { value: WINDOW.z },
  };
  const depthFront = 6.5;
  const hwRoom = W.roomHalfW;

  // floor
  const floorMat = floorMaterial(roomUniforms);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(hwRoom * 2, depthFront - W.wallZ), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, W.floorY, (depthFront + W.wallZ) / 2);
  floor.receiveShadow = true;
  group.add(floor);

  // back wall with the arched opening
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xcdb99c, roughness: 0.93 });
  const shape = new THREE.Shape();
  shape.moveTo(-hwRoom, W.floorY);
  shape.lineTo(hwRoom, W.floorY);
  shape.lineTo(hwRoom, W.ceilingY);
  shape.lineTo(-hwRoom, W.ceilingY);
  shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-WINDOW.halfW, WINDOW.sill);
  hole.lineTo(-WINDOW.halfW, WINDOW.spring);
  hole.absarc(0, WINDOW.spring, WINDOW.halfW, Math.PI, 0, true);
  hole.lineTo(WINDOW.halfW, WINDOW.sill);
  hole.closePath();
  shape.holes.push(hole);
  const wall = new THREE.Mesh(new THREE.ShapeGeometry(shape, 48), wallMat);
  wall.position.z = W.wallZ;
  wall.receiveShadow = true;
  group.add(wall);
  // side walls and ceiling
  const sideGeo = new THREE.PlaneGeometry(depthFront - W.wallZ, W.ceilingY - W.floorY);
  // texture coordinates in metres, like the back wall
  const suv = sideGeo.getAttribute('uv');
  for (let i = 0; i < suv.count; i++) suv.setXY(i, suv.getX(i) * (depthFront - W.wallZ), suv.getY(i) * (W.ceilingY - W.floorY));
  for (const sx of [-1, 1]) {
    const s = new THREE.Mesh(sideGeo, wallMat);
    s.rotation.y = -sx * Math.PI / 2;
    s.position.set(sx * hwRoom, (W.ceilingY + W.floorY) / 2, (depthFront + W.wallZ) / 2);
    s.receiveShadow = true;
    group.add(s);
  }
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0xe6e1d6, roughness: 0.95 });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(hwRoom * 2, depthFront - W.wallZ), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, W.ceilingY, (depthFront + W.wallZ) / 2);
  group.add(ceil);

  // painted woodwork: window frame, glazing bars, sill, reveal, skirting, cornice
  const wood: THREE.BufferGeometry[] = [];
  const fz = W.wallZ - 0.03, fd = 0.05, t = 0.028;
  const { halfW: hw, sill, spring } = WINDOW;
  for (const x of [-0.5, 0, 0.5]) wood.push(box(t, spring - sill + (x === 0 ? hw : hw * Math.sqrt(0.75)), fd, x * hw, (sill + spring + (x === 0 ? hw : hw * Math.sqrt(0.75))) / 2, fz));
  for (let i = 1; i <= 3; i++) wood.push(box(hw * 2, t, fd, 0, sill + ((spring - sill) / 3) * i, fz));
  const arc = (r: number, tube: number): THREE.BufferGeometry => {
    const g = new THREE.TorusGeometry(r, tube, 6, 48, Math.PI);
    g.scale(1, 1, fd / (tube * 2));
    g.translate(0, spring, fz);
    return g;
  };
  wood.push(arc(hw * 0.5, t / 2));
  // outer casing (slightly proud of the wall) and reveal
  const casing = (r: number, tube: number, zz: number, dz: number): void => {
    const g = new THREE.TorusGeometry(r, tube, 8, 64, Math.PI);
    g.scale(1, 1, dz / (tube * 2));
    g.translate(0, spring, zz);
    wood.push(g);
    for (const sx of [-1, 1]) wood.push(box(tube * 2, spring - sill, dz, sx * r, (spring + sill) / 2, zz));
  };
  casing(hw + 0.045, 0.05, W.wallZ + 0.012, 0.03);
  casing(hw + 0.002, 0.02, W.wallZ - 0.03, 0.1);
  wood.push(box(hw * 2 + 0.26, 0.035, 0.24, 0, sill - 0.017, W.wallZ + 0.075));
  wood.push(box(hw * 2 + 0.2, 0.05, 0.03, 0, sill - 0.06, W.wallZ + 0.012));
  // skirting boards and cornice
  wood.push(box(hwRoom * 2, 0.11, 0.022, 0, W.floorY + 0.055, W.wallZ + 0.011));
  wood.push(box(hwRoom * 2, 0.07, 0.05, 0, W.ceilingY - 0.035, W.wallZ + 0.025));
  for (const sx of [-1, 1]) {
    wood.push(box(0.022, 0.11, depthFront - W.wallZ, sx * (hwRoom - 0.011), W.floorY + 0.055, (depthFront + W.wallZ) / 2));
    wood.push(box(0.05, 0.07, depthFront - W.wallZ, sx * (hwRoom - 0.025), W.ceilingY - 0.035, (depthFront + W.wallZ) / 2));
  }
  const woodMesh = new THREE.Mesh(mergeGeometries(wood.map((g) => (g.index ? g.toNonIndexed() : g)), false), new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.5 }));
  woodMesh.castShadow = false;
  woodMesh.receiveShadow = true;
  group.add(woodMesh);

  // the view outside
  const sky: SkyUniforms = {
    uTop: { value: new THREE.Color(0x4f8fd6) },
    uHorizon: { value: new THREE.Color(0xcfe3f5) },
    uGround: { value: new THREE.Color(0x4f7a3a) },
    uSunPos: { value: new THREE.Vector2(0.5, 1.5) },
    uSunGlow: { value: new THREE.Color(1, 0.9, 0.7) },
    uNight: { value: 0 },
    uTime: { value: 0 },
  };
  const skyMesh = new THREE.Mesh(new THREE.PlaneGeometry(9, 7), skyMaterial(sky));
  skyMesh.position.set(0, 0.6, W.wallZ - 2.2);
  group.add(skyMesh);

  // the glass: misted with condensation, clear where drops have gathered and run
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(WINDOW.halfW * 2, WINDOW.spring + WINDOW.halfW - WINDOW.sill),
    new THREE.ShaderMaterial({
      uniforms: sky as unknown as Record<string, THREE.IUniform>,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: (/* glsl */ `
varying vec2 vP;
uniform vec3 uHorizon; uniform vec3 uSunGlow; uniform float uNight; uniform float uTime;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vP;
  // Condensation forms where the glass is coldest and gathers where water comes to rest: along the bottom of each
  // pane and beside the glazing bars. So everything here is worked out pane by pane.
  float wy = p.y + \${CY};
  float paneW = \${HW} * 0.5, paneH = \${PH};
  float cx = (p.x + \${HW}) / paneW;
  float rowF = (wy - (\${SILL})) / paneH;
  bool arch = wy > \${SPRING};
  float paneId = floor(cx) + 7.0 * (arch ? 3.0 : floor(rowF));
  float yb = arch ? wy - (\${SPRING}) : fract(rowF) * paneH;          // metres above the bar the pane stands on
  float yt = arch ? 1.0 : (1.0 - fract(rowF)) * paneH;
  float ex = min(fract(cx), 1.0 - fract(cx)) * paneW;              // metres from the nearer upright bar
  float wetPane = 0.55 + 0.75 * h(vec2(paneId, 3.7));              // some panes sweat more than others
  float patchy = n(p * 3.1 + 1.0) * 0.6 + n(p * 9.0) * 0.4;
  float mist = (0.95 * exp(-yb / 0.11) + 0.4 * exp(-ex / 0.035) + 0.2 * exp(-yt / 0.05) + 0.1) * wetPane * (0.55 + 0.9 * patchy);
  // beads: they only exist where there is mist to feed them, they are bigger where it is thicker, and the largest
  // hang in a row along the bottom of the pane
  float bead = 0.0, glint = 0.0, shade = 0.0;
  for (int k = 0; k < 2; k++) {
    float sc = k == 0 ? 120.0 : 260.0;
    vec2 g = p * sc + float(k) * 17.3, ip = floor(g);
    vec2 o = fract(g) - 0.5 - (vec2(h(ip + 1.3), h(ip + 6.1)) - 0.5) * 0.7;
    float want = clamp(mist * (k == 0 ? 0.5 : 0.9) - 0.2, 0.0, 0.8);
    float has = step(h(ip + 4.4), want);
    float rr = (0.1 + 0.26 * h(ip + 2.2)) * (0.6 + 0.5 * clamp(mist, 0.0, 1.0));
    o.y *= 0.88;                                                   // a bead on a pane hangs a little
    float dd = length(o);
    bead = max(bead, smoothstep(rr, rr * 0.75, dd) * has);
    glint = max(glint, smoothstep(rr * 0.45, rr * 0.15, length(o - vec2(-0.3, 0.38) * rr)) * has);
    shade = max(shade, smoothstep(rr, rr * 0.5, dd) * smoothstep(-0.2 * rr, -0.9 * rr, o.y) * has);
  }
  float lipX = p.x * 110.0, lipId = floor(lipX);
  float lipR = 0.002 + 0.0045 * h(vec2(lipId, paneId));
  float lip = smoothstep(lipR, lipR * 0.7, length(vec2((fract(lipX) - 0.5) / 110.0, yb - lipR * 0.9))) * step(0.45, h(vec2(lipId, 5.0 + paneId))) * (arch ? 0.0 : 1.0);
  // runs: a bead that grew too heavy has slid down, leaving a clear track that ends at the bar below
  float col_ = floor(p.x * 60.0);
  float runTop = (0.25 + 0.7 * h(vec2(col_, 3.0 + paneId))) * paneH;
  float run = step(0.86, h(vec2(col_, 7.0 + paneId))) * smoothstep(0.5, 0.2, abs(fract(p.x * 60.0 + 0.3 * sin(wy * 23.0 + col_)) - 0.5)) * step(yb, runTop) * smoothstep(0.0, 0.03, mist);
  float clear_ = max(max(run, bead), lip);
  float fog = mist * (1.0 - 0.8 * clear_);
  float day = 1.0 - uNight;
  vec3 c = mix(uHorizon, vec3(1.0), 0.25) * (0.2 + 0.6 * day) + uSunGlow * 0.2;
  glint = max(glint, lip * smoothstep(0.5, 0.9, h(vec2(lipId, 1.0))));
  float a = clamp(fog * 0.3, 0.0, 0.5) + glint * 0.4 + 0.18 * shade;
  c = mix(c, c * 0.25, shade * (1.0 - glint));
  c += glint * (uSunGlow + 0.3) * 1.4;
  gl_FragColor = vec4(c, a * (0.3 + 0.7 * day));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`).replace(/\$\{(\w+)\}/g, (_m, k: string) => GLASS_DIMS[k]!),
    }),
  );
  glass.position.set(0, (WINDOW.sill + WINDOW.spring + WINDOW.halfW) / 2, W.wallZ - 0.06);
  glass.renderOrder = 1;
  group.add(glass);
  // sun shafts hanging in the humid air between the window and the plant
  const shaftU = { uSunDir: roomUniforms.uSunDir, uSunCol: roomUniforms.uSunCol, uTime: sky.uTime };
  const shafts = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 2.9),
    new THREE.ShaderMaterial({
      uniforms: shaftU as unknown as Record<string, THREE.IUniform>,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `varying vec2 vP; void main() { vP = position.xy + vec2(0.0, 0.25); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
varying vec2 vP;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uTime;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  // light comes in through the window and travels down and across, opposite to the sun
  vec2 r = normalize(vec2(-uSunDir.x, -max(uSunDir.y, 0.15)));
  vec2 q = vec2(-r.y, r.x);
  float across = dot(vP - vec2(0.0, 0.6), q), along = dot(vP - vec2(0.0, 0.6), r);
  float beams = n(vec2(across * 5.0, uTime * 0.03)) * 0.6 + n(vec2(across * 13.0 + 4.0, uTime * 0.05)) * 0.4;
  beams = smoothstep(0.42, 0.8, beams);
  float inWin = smoothstep(0.85, 0.45, abs(across)) * smoothstep(-0.9, 0.1, along) * smoothstep(2.2, 0.4, along);
  float edge = smoothstep(1.8, 1.2, abs(vP.x)) * smoothstep(1.45, 0.9, abs(vP.y - 0.25));
  float motes = 0.85 + 0.3 * n(vP * 9.0 + uTime * 0.05);
  gl_FragColor = vec4(uSunCol * beams * inWin * edge * motes * 0.011 * smoothstep(0.02, 0.3, uSunDir.y), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }),
  );
  shafts.position.set(0, 0.35, W.wallZ + 0.12);
  shafts.renderOrder = 2;
  group.add(shafts);

  // stand, pot
  // wrought iron that has stood in a damp room for years: paint gone dull, rust in the joints and low down
  const iron = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.52, metalness: 0.75 });
  iron.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOPos;\n' + NOISE)
      .replace('#include <color_fragment>', '#include <color_fragment>\n{ vec2 q = vec2(vOPos.x + vOPos.z * 0.7, vOPos.y); float big = tn(q * vec2(31.0, 7.0)) * 0.6 + tn(q * vec2(67.0, 19.0) + 4.0) * 0.4; float fine = tn(q * 260.0) * 0.5 + tn(q.yx * 610.0) * 0.5; gR = smoothstep(0.66, 0.84, big + 0.22 * (fine - 0.5) + 0.14 * smoothstep(0.2, -1.2, vOPos.y)); vec3 rust = mix(vec3(0.09, 0.035, 0.015), vec3(0.24, 0.1, 0.04), fine); diffuseColor.rgb = mix(diffuseColor.rgb * (0.7 + 0.6 * fine), rust, gR); gH = fine * (0.0001 + 0.0003 * gR) * (1.0 - smoothstep(0.15, 0.5, fwidth(q.x * 260.0))); }')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness + 0.25 * (gH * 900.0 - 0.3), 0.95, gR);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1.0 - 0.9 * gR);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpN(normal, -vViewPosition, gH);');
  };
  const stand = new THREE.Mesh(buildStand(), iron);
  stand.castShadow = stand.receiveShadow = true;
  group.add(stand);
  const { pot, soil } = buildPot();
  const terracotta = new THREE.MeshStandardMaterial({ color: 0xb4633c, roughness: 0.88, side: THREE.DoubleSide });
  // old terracotta: salts bloom white where water evaporates through the wall, algae greens the damp parts, and the
  // surface is pitted and gritty
  terracotta.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOPos;\n' + NOISE)
      .replace('#include <color_fragment>', '#include <color_fragment>\n{ float ang = atan(vOPos.z, vOPos.x); vec2 q = vec2(ang * 0.11, vOPos.y); float grit = tn(q * 420.0) * 0.5 + tn(q * 1100.0 + 7.0) * 0.5; float n1 = tn(q * 36.0) * 0.6 + tn(q * 110.0) * 0.4; float big = tn(q * 9.0 + 3.0) * 0.6 + tn(q * 21.0) * 0.4; float hy = smoothstep(-0.17, -0.02, vOPos.y); diffuseColor.rgb *= 0.72 + 0.4 * n1; diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.25, 0.6, big + 0.3 * hy)); float salt = smoothstep(0.5, 0.78, big * 0.7 + n1 * 0.45 + 0.12 * sin(vOPos.y * 60.0)) * (0.5 + 0.5 * grit); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.7, 0.62), salt * 0.7); float algae = smoothstep(0.55, 0.8, tn(q * 14.0 + 20.0) * 0.7 + n1 * 0.3 + 0.3 * smoothstep(-0.06, -0.17, vOPos.y) + 0.2 * smoothstep(-0.04, -0.015, vOPos.y)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.22, 0.07) * (0.6 + 0.8 * grit), algae * 0.65); gR = 0.8 + 0.2 * grit - 0.1 * algae; float gf = 1.0 - smoothstep(0.15, 0.5, fwidth(q.y * 420.0)); gH = 0.00012 * grit * gf + 0.0003 * n1 * (1.0 - smoothstep(0.1, 0.4, fwidth(q.y * 36.0))) + 0.0002 * salt * gf; }')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpN(normal, -vViewPosition, gH);');
  };
  const potMesh = new THREE.Mesh(pot, terracotta);
  potMesh.castShadow = potMesh.receiveShadow = true;
  group.add(potMesh);
  // top dressing: dark peat with tufts of pale sphagnum
  const soilMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  soilMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOPos;\n' + NOISE)
      // live sphagnum is a carpet of little star-shaped heads, pale green to straw, over darker strands; peat shows between
      .replace('#include <color_fragment>', '#include <color_fragment>\n{ vec2 q = vOPos.xz; float tuft = tn(q * 38.0) * 0.6 + tn(q * 90.0 + 3.0) * 0.4; float fibre = tn(q * vec2(420.0, 160.0)) * 0.5 + tn(q.yx * vec2(380.0, 140.0) + 9.0) * 0.5; vec2 g = q * 230.0, ip = floor(g); float f1 = 9.0; vec2 nr = vec2(0.0); float id = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)); vec2 r = vec2(th(ip + o), th(ip + o + 19.0)); vec2 d = o + 0.15 + 0.7 * r - fract(g); float dd = dot(d, d); if (dd < f1) { f1 = dd; nr = d; id = r.x; } } float rad = sqrt(f1); float star = 0.75 + 0.25 * cos(atan(nr.y, nr.x) * 7.0 + id * 6.28); float head = smoothstep(0.5 * star, 0.1, rad); float moss = smoothstep(0.3, 0.5, tuft); vec3 peat = vec3(0.05, 0.033, 0.02) * (0.6 + 0.9 * fibre); vec3 sph = mix(mix(vec3(0.34, 0.3, 0.13), vec3(0.2, 0.3, 0.08), tn(q * 21.0 + 5.0)), vec3(0.5, 0.42, 0.2), step(0.8, id) * 0.6) * (0.35 + 0.9 * head) * (0.8 + 0.3 * fibre); diffuseColor.rgb = mix(peat, sph, moss) * (0.75 + 0.25 * smoothstep(0.2, 0.7, tuft)); gH = moss * head * 0.0016 + 0.0003 * fibre; }')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpN(normal, -vViewPosition, gH);');
  };
  const soilMesh = new THREE.Mesh(soil, soilMat);
  soilMesh.receiveShadow = true;
  group.add(soilMesh);
  // two spare pots on the lower shelves
  for (const [x, y, z, s] of [[-0.12, W.shelfY - 0.36, 0.2, 0.42], [0.13, W.shelfY - 0.68, 0.3, 0.55]] as const) {
    const p = new THREE.Mesh(pot, terracotta);
    p.scale.setScalar(s);
    p.position.set(x, y - (W.shelfY) * s, z);
    p.castShadow = p.receiveShadow = true;
    group.add(p);
  }

  // pendant lamp: hangs from the ceiling above and a little in front of the plant
  const lamp = new THREE.Group();
  const lampX = 0.0, lampZ = 0.3, shadeY = 1.44;
  lamp.position.set(lampX, W.ceilingY, lampZ);
  const drop = W.ceilingY - shadeY;
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.45, metalness: 0.7 });
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, drop - 0.1, 6), dark);
  cord.position.y = -(drop - 0.1) / 2;
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.02, 20), dark);
  rose.position.y = -0.01;
  const sp: THREE.Vector2[] = [new THREE.Vector2(0.02, 0), new THREE.Vector2(0.03, -0.02), new THREE.Vector2(0.06, -0.05), new THREE.Vector2(0.135, -0.1), new THREE.Vector2(0.165, -0.13), new THREE.Vector2(0.17, -0.138)];
  const lampGlow = new THREE.MeshStandardMaterial({ color: 0xd9c8a8, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide, emissive: 0xffd9a0, emissiveIntensity: 0.4 });
  const shade = new THREE.Mesh(new THREE.LatheGeometry(sp, 40), lampGlow);
  shade.position.y = -(drop - 0.1);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.05, 12), dark);
  cap.position.y = -(drop - 0.1) + 0.02;
  const bulb = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
  const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 12), bulb);
  bulbMesh.position.y = -(drop - 0.1) - 0.085;
  lamp.add(cord, rose, shade, cap, bulbMesh);
  group.add(lamp);

  loadSurfaces(floorMat, wallMat, [hwRoom * 2, depthFront - W.wallZ], maxAniso);
  const decor = buildDecor(sill + 0.0005, W.wallZ + 0.195);
  group.add(decor.group);

  return { group, lamp, lampGlow, bulb, wallMat, glow: decor.glow, roomUniforms, sky, lampPos: new THREE.Vector3(lampX, shadeY - 0.1, lampZ) };
}
