// One shader for the whole plant. Colours and patterns are procedural, driven by a
// per-organ row in the look table, so a merged mesh draws in one call and
// patterns stay crisp at any zoom.
import * as THREE from 'three';
import { LOOK_ROW_TEXELS } from '../geom/look';

export const LOOK_ROWS = 1024;

export interface PlantUniforms {
  uLook: { value: THREE.DataTexture };
  uWindTime: { value: number };
  uWindAmp: { value: number };
  uPlantTime: { value: number };
  uSelRow: { value: number };
  uPulse: { value: number };
  /** view-space direction toward the back light and its colour, for leaf translucency and rim */
  uBackDir: { value: THREE.Vector3 };
  uBackCol: { value: THREE.Color };
  uKeyDir: { value: THREE.Vector3 };
  uKeyCol: { value: THREE.Color };
  uRimCol: { value: THREE.Color };
  uDapX: { value: THREE.Vector3 };
  uDapY: { value: THREE.Vector3 };
  uDapple: { value: number };
  uDapT: { value: number };
  uWet: { value: number };
  uDry: { value: number };
}

export class LookTable {
  readonly data = new Float32Array(LOOK_ROW_TEXELS * LOOK_ROWS * 4);
  readonly texture: THREE.DataTexture;
  constructor() {
    this.texture = new THREE.DataTexture(this.data, LOOK_ROW_TEXELS, LOOK_ROWS, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.needsUpdate = true;
  }
  setRow(row: number, floats: Float32Array): void {
    if (row < 0 || row >= LOOK_ROWS) return;
    this.data.set(floats, row * LOOK_ROW_TEXELS * 4);
    this.texture.needsUpdate = true;
  }
  /** Change only the senescence value of a row. */
  setSenescence(row: number, s: number): void {
    const k = row * LOOK_ROW_TEXELS * 4 + 20;
    if (this.data[k] !== s) {
      this.data[k] = s;
      this.texture.needsUpdate = true;
    }
  }
}

const VERT_PARS = /* glsl */ `
attribute vec3 aLocal;
attribute vec4 aMeta;
attribute vec3 aSwayPos;
varying vec3 vWorldP;
uniform highp sampler2D uLook;
uniform float uDry;
uniform float uWindTime;
uniform float uWindAmp;
varying vec3 vLocal;
varying vec4 vMeta;
varying vec2 vPUv;
vec3 windField(vec3 p, float t) {
  float g = sin(t * 0.83 + p.x * 1.3 + p.z * 0.7) * 0.6 + sin(t * 1.71 + p.x * 2.1 - p.y * 1.1) * 0.3 + sin(t * 3.07 + p.y * 3.0 + p.z * 2.0) * 0.1;
  float h = sin(t * 1.19 + p.z * 1.9 + p.y * 0.8) * 0.5 + sin(t * 2.33 - p.x * 1.5) * 0.3;
  return vec3(g, 0.1 * sin(t * 2.1 + p.x * 2.0), h * 0.6);
}
`;
const VERT_BEGIN = /* glsl */ `
float lookA = aMeta.y > 0.5 && aMeta.y < 9.5 ? texelFetch(uLook, ivec2(5, int(aMeta.x + 0.5)), 0).x : 0.0;
if (lookA > 1.0) {
  // A dead organ that has let go shrivels away to nothing: a pitcher into its own base, a leaf and its tendril back to
  // the node. Doing this here, not by discarding pixels, keeps every plant pixel opaque, which is what lets a phone's
  // GPU skip the hidden ones.
  float gone = clamp(lookA - 1.0, 0.0, 1.0);
  // (that point travels with the vertex itself. It used to be read from the look table for leaves and tendrils; a
  // vertex must never be sent anywhere that depends on what a texture happens to hold.)
  vec3 to = aSwayPos;
  // nothing shrivels across more than its own length: a target further off than any organ is long is ignored
  if (distance(to, transformed) < 0.75) transformed = mix(transformed, to, gone * gone * (3.0 - 2.0 * gone));
}
if (aMeta.y > 1.5 && aMeta.y < 2.5) {
  // a thirsty leaf lets its margins hang; a dying one rolls them right under. The midrib stays put, so every joint holds.
  float sen = clamp(lookA, 0.0, 1.0);
  float as = abs(uv.x * 2.0 - 1.0);
  float sx = uv.x * 2.0 - 1.0;
  float curl = uDry * 0.55 + sen * 0.9;
  // dry tissue does not fold evenly: each half buckles its own way, and the very edge curls up tight and brittle
  float ripple = 1.0 + sen * (0.3 * sin(uv.y * 17.0 + aMeta.x) + 0.16 * sin(uv.y * 23.0 + aMeta.x * 1.7 + sx * 2.4)) + 0.2 * sen * sin(aMeta.x * 2.3) * sign(sx);
  float edge = mix(as * as, as * as * (0.6 + 0.6 * as * as), sen);
  transformed -= normal * aLocal.x * edge * curl * 0.75 * ripple;
  // and the blade as a whole sags and shrinks a little toward the midrib, unevenly along its length
  transformed -= normal * aLocal.x * sen * 0.22 * as * sin(uv.y * 6.3 + aMeta.x * 0.9);
}
{
  // leaves and tendrils bend: the wind is taken where each vertex is. Everything else swings about its pivot.
  bool flex = aMeta.y > 0.5 && aMeta.y < 2.5;
  vec3 wf = windField(flex ? position : aSwayPos, uWindTime) * uWindAmp;
  vec3 rel = flex ? vec3(0.0) : transformed - aSwayPos;
  vec3 ax = vec3(wf.z, 0.0, -wf.x);
  transformed += wf * aMeta.z + cross(ax, rel) * aMeta.w;
}
`;

const FRAG_PARS = /* glsl */ `
uniform highp sampler2D uLook;
uniform float uPlantTime;
uniform float uSelRow;
uniform float uPulse;
uniform vec3 uBackDir;
uniform vec3 uBackCol;
uniform vec3 uKeyDir;
uniform vec3 uKeyCol;
uniform vec3 uRimCol;
uniform vec3 uDapX;
uniform vec3 uDapY;
uniform float uDapple;
uniform float uDapT;
uniform float uWet;
uniform float uWindTime;
varying vec3 vWorldP;
varying vec3 vLocal;
varying vec4 vMeta;
varying vec2 vPUv;

float gRough; float gBump; float gTrans; vec3 gAlbedo; float gRimK; float gAO; vec3 gTint; float gCoat; float gSSS;
// gThick: how much tissue light crosses on its way through (1 = a mature blade). gSpec scales every reflection.
// gCoatR: 0 = a tight cuticle highlight, 1 = a broad dull one. gKeyShadow: the sun's shadow at this point.
float gThick; float gSpec; float gCoatR; float gKeyShadow;
float gMetal; vec3 gEmit; float gNdv;
// what a theme paints: body colour, rim colour, lining colour, glow, finish
vec3 tCol; vec3 tPeri; vec3 tIn; vec3 tEmit; float tRough; float tMetal; float tBump; float tCoat;
vec2 gNear;

float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float aastep(float e, float x) { float w = fwidth(x) * 0.75 + 1e-6; return smoothstep(e - w, e + w, x); }
float pnoise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, per), x1 = mod(i.x + 1.0, per);
  return mix(mix(h12(vec2(x0, i.y)), h12(vec2(x1, i.y)), f.x), mix(h12(vec2(x0, i.y + 1.0)), h12(vec2(x1, i.y + 1.0)), f.x), f.y);
}
float pfbm(vec2 p, float per) { return 0.55 * pnoise(p, per) + 0.3 * pnoise(p * 2.0 + 7.3, per * 2.0) + 0.15 * pnoise(p * 4.0 + 3.1, per * 4.0); }
// x: F1, y: F2, zw: random of the nearest cell. gNear = vector to the nearest point.
vec4 worley(vec2 p, float per) {
  vec2 ip = floor(p), fp = fract(p);
  float f1 = 9.0, f2 = 9.0; vec2 rn = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y));
    vec2 c = ip + o; c.x = mod(c.x, per);
    vec2 r = h22(c);
    vec2 d = o + 0.12 + r * 0.76 - fp;
    float dd = dot(d, d);
    if (dd < f1) { f2 = f1; f1 = dd; rn = r; gNear = d; } else if (dd < f2) { f2 = dd; }
  }
  return vec4(sqrt(f1), sqrt(f2), rn);
}

float patternMask(float kind, vec2 uvw, float cells, float aspect, float seed, float density) {
  if (kind < 0.5) return 0.0;
  vec2 p = vec2(uvw.x * cells, uvw.y * cells / aspect + floor(seed) * 3.0);
  float per = cells;
  if (kind < 1.5) { // speckled: flecks elongated along the axis, two sizes
    vec2 q = vec2(p.x * 2.0, p.y * 1.05);
    vec4 w = worley(q, per * 2.0);
    float m = (1.0 - aastep(0.14 + 0.28 * w.z, w.x)) * step(w.w, density + 0.3);
    vec4 w2 = worley(vec2(q.x * 2.0, q.y * 2.0 + 11.0), per * 4.0);
    float m2 = (1.0 - aastep(0.1 + 0.2 * w2.z, w2.x)) * step(w2.w, density * 0.9);
    return max(m, m2);
  }
  if (kind < 2.5) { // blotched
    // pigment thins out over a millimetre or two at the edge of a blotch, and the edge is frayed
    float n = pfbm(p * vec2(1.0, 0.8), per) + 0.05 * (pnoise(p * vec2(9.0, 7.0), per * 9.0) - 0.5);
    float th = mix(0.6, 0.42, density);
    float m = smoothstep(th - 0.03, th + 0.045, n);
    vec4 w = worley(vec2(p.x * 4.0, p.y * 3.0), per * 4.0);
    float dots = (1.0 - aastep(0.2 * w.z + 0.08, w.x)) * smoothstep(mix(0.6, 0.42, density) - 0.14, mix(0.6, 0.42, density), n);
    return max(m, dots);
  }
  if (kind < 3.5) { // leopard rosettes
    vec4 w = worley(p * vec2(1.0, 0.9), per);
    float r0 = 0.25 + 0.13 * w.z;
    float ring = aastep(r0 - 0.11, w.x) * (1.0 - aastep(r0 + 0.07, w.x));
    float ang = atan(gNear.y, gNear.x);
    float gap = aastep(-0.6, sin(ang * 3.0 + w.w * 6.2832));
    float centre = (1.0 - aastep(r0 - 0.11, w.x)) * 0.32;
    return (ring * gap + centre) * step(w.w, density + 0.45);
  }
  if (kind < 4.5) { // striped along the axis
    float n = cells * 2.0;
    float x = uvw.x * n + 0.3 * (pnoise(vec2(p.x, p.y * 0.4), per) - 0.5);
    float id = mod(floor(x), n);
    float tri = abs(fract(x) - 0.5) * 2.0;
    float wd = (0.25 + 0.5 * h12(vec2(id, seed))) * (0.45 + 0.8 * density);
    // (a stripe is a run of dashes of uneven weight, with soft ends)
    float broken = smoothstep(0.3, 0.6, pnoise(vec2(id * 3.0, p.y * 0.55 + id), n * 3.0));
    return (1.0 - smoothstep(wd - 0.12, wd + 0.12, tri)) * broken * (0.55 + 0.45 * pnoise(vec2(p.x * 2.0, p.y * 1.6 + 3.0), per * 2.0));
  }
  if (kind < 5.5) { // tiger bands round the body
    float y = p.y * 0.75 + 1.9 * pnoise(p * vec2(1.0, 0.8), per) + 0.5 * pnoise(p * vec2(3.0, 2.6) + 5.0, per * 3.0);
    float id = floor(y);
    float tri = abs(fract(y) - 0.5) * 2.0;
    float wd = (0.2 + 0.5 * h12(vec2(id, seed + 3.0))) * (0.5 + density) * (0.35 + 1.0 * pnoise(vec2(p.x, id * 3.7), per));
    float brk = smoothstep(0.28, 0.62, pnoise(vec2(p.x * 2.0, p.y * 1.4 + id), per * 2.0));
    return (1.0 - smoothstep(wd - 0.1, wd + 0.1, tri + 0.2 * (pnoise(p * vec2(7.0, 5.0), per * 7.0) - 0.5))) * brk;
  }
  if (kind < 6.5) { // veined net
    vec4 w = worley(p * vec2(1.0, 0.55), per);
    float net = 1.0 - aastep(0.05 + 0.06 * density, w.y - w.x);
    float lx = abs(fract(uvw.x * cells * 3.0 + 0.2 * pnoise(vec2(p.x * 3.0, p.y), per * 3.0)) - 0.5) * 2.0;
    return max(net, (1.0 - aastep(0.1, lx)) * 0.6);
  }
  if (kind < 7.5) { // flushed
    return smoothstep(0.2, 0.95, uvw.y + 0.4 * (pfbm(p * vec2(1.0, 0.6), per) - 0.5) + (density - 0.5) * 0.5);
  }
  if (kind > 8.5 && kind < 9.5) { // marbled: wandering veins of pigment, thick and thin
    float w1 = pfbm(p * vec2(1.0, 0.8), per);
    float n = pfbm(p * vec2(1.0, 0.8) + vec2(0.0, 3.0 * w1), per);
    float wd = 0.03 + 0.09 * density * pnoise(p * 2.0 + 9.0, per * 2.0);
    return 1.0 - smoothstep(wd, wd + 0.035, abs(n - 0.5));
  }
  if (kind > 9.5) { // eyed: a dark pupil in a pale iris, ringed
    vec4 w = worley(p * vec2(1.0, 0.8), per);
    float r0 = 0.3 + 0.1 * w.z;
    float has = step(w.w, density + 0.35);
    float ring = aastep(r0 - 0.07, w.x) * (1.0 - aastep(r0, w.x));
    float pupil = 1.0 - aastep(r0 * 0.38, w.x);
    return (ring + pupil) * has;
  }
  // dipped
  float edge = mix(0.78, 0.42, density) + 0.05 * (pnoise(vec2(p.x * 2.0, seed), per * 2.0) - 0.5);
  return aastep(edge, uvw.y);
}

vec3 hsv(float h, float s, float v) { vec3 k = clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k * k, s); }

// Themes: nothing here is meant to look grown. P is in metric coordinates (P.x repeats every cells units), x runs 0..1
// round the body and a 0..1 up it.
void themePaint(float th, vec2 P, float x, float a, float seed, float cells) {
  float hue = fract(seed * 0.61803);
  float n = pfbm(P + vec2(seed, seed * 0.7), cells);
  float T = uWindTime;
  tRough = 0.45; tMetal = 0.0; tEmit = vec3(0.0); tBump = 0.0; tCoat = 0.15;
  tCol = vec3(0.5); tPeri = hsv(hue + 0.5, 0.8, 0.8); tIn = vec3(0.3);
  if (th < 1.5) { // nebula: dust clouds and stars
    float n2 = pnoise(P * 2.0 + vec2(3.0, seed), cells * 2.0);
    tCol = mix(vec3(0.012, 0.008, 0.05), hsv(0.72 + 0.2 * hue, 0.85, 0.45), smoothstep(0.35, 0.75, n));
    tCol = mix(tCol, hsv(0.9 + 0.15 * hue, 0.7, 0.8), smoothstep(0.55, 0.9, n2) * n);
    vec4 w = worley(P * 5.0, cells * 5.0);
    float star = smoothstep(0.11, 0.0, w.x) * step(0.5, w.z) * (1.0 - smoothstep(0.25, 0.7, fwidth(P.x * 5.0)));
    tEmit = vec3(1.0, 0.95, 0.85) * star * (1.4 + 0.9 * sin(T * 2.0 + w.w * 40.0)) + tCol * 0.3;
    tPeri = hsv(0.9 + 0.15 * hue, 0.6, 0.9); tIn = vec3(0.05, 0.02, 0.15); tRough = 0.3;
  } else if (th < 2.5) { // rainbow: the whole wheel, swirling up the body
    float h = a * 1.15 + 0.12 * sin(x * 12.566 + a * 5.0) + 0.1 * (n - 0.5) + hue;
    tCol = hsv(h, 0.85, 0.85);
    tPeri = hsv(h + 0.5, 0.5, 1.0); tIn = hsv(h + 0.3, 0.6, 0.6); tRough = 0.35;
  } else if (th < 3.5) { // lava: a black crust over fire
    vec4 w = worley(P * 2.0 + 0.5 * (n - 0.5), cells * 2.0);
    float crack = 1.0 - smoothstep(0.0, 0.16, w.y - w.x);
    float heat = crack * (0.7 + 0.3 * sin(T * 1.3 + w.z * 6.28 + a * 4.0));
    tCol = mix(vec3(0.03, 0.022, 0.02) * (0.5 + w.z), vec3(0.9, 0.2, 0.02), crack);
    tEmit = vec3(2.4, 0.6, 0.04) * heat + vec3(0.9, 0.5, 0.1) * heat * heat;
    tRough = 0.9 - 0.5 * crack; tBump = 0.0006 * (1.0 - crack); tCoat = 0.0;
    tPeri = vec3(1.0, 0.45, 0.05); tIn = vec3(1.0, 0.3, 0.02);
  } else if (th < 4.5) { // neon grid
    float gx = abs(fract(x * cells * 2.0) - 0.5), gy = abs(fract(P.y * 2.0) - 0.5);
    float line = max(1.0 - aastep(0.045, 0.5 - gx), 1.0 - aastep(0.045, 0.5 - gy));
    float run = smoothstep(0.92, 1.0, sin(P.y * 1.3 - T * 1.5 + floor(x * cells * 2.0) * 1.7));
    vec3 neon = hsv(hue, 0.9, 1.0);
    tCol = mix(vec3(0.01, 0.012, 0.03), neon * 0.4, line);
    tEmit = neon * line * (1.3 + 2.5 * run);
    tRough = 0.22; tCoat = 0.6; tPeri = neon; tIn = hsv(hue + 0.5, 0.9, 0.5);
  } else if (th < 5.5) { // candy cane: a spiral of two glossy stripes
    float d = fract(x * 3.0 + a * 2.4 + 0.04 * (n - 0.5));
    float stripe = aastep(0.5, d) * (1.0 - aastep(0.97, d)) + (1.0 - aastep(0.03, d));
    float thin = aastep(0.2, d) * (1.0 - aastep(0.27, d));
    tCol = mix(vec3(0.92, 0.9, 0.86), hsv(hue, 0.9, 0.75), clamp(stripe, 0.0, 1.0));
    tCol = mix(tCol, hsv(hue + 0.33, 0.8, 0.6), thin);
    tRough = 0.12; tCoat = 1.0; tPeri = vec3(0.95); tIn = hsv(hue, 0.5, 0.9);
  } else if (th < 6.5) { // polka dot
    vec2 g = vec2(P.x, P.y * 1.15);
    g.x += 0.5 * mod(floor(g.y), 2.0);
    float dotR = 0.24 + 0.12 * fract(seed * 0.37);
    float d = 1.0 - aastep(dotR, length(fract(g) - 0.5));
    tCol = mix(hsv(hue, 0.7, 0.8), hsv(hue + 0.45, 0.8, 0.9), d);
    tRough = 0.4; tPeri = hsv(hue + 0.45, 0.8, 0.9); tIn = hsv(hue, 0.6, 0.5);
  } else if (th < 7.5) { // zebra
    float y = a * 8.0 + 2.6 * pnoise(P * vec2(1.0, 0.7) + seed, cells) + 0.6 * pnoise(P * 3.0, cells * 3.0);
    float st = aastep(0.5, abs(fract(y) - 0.5) * 2.0);
    tCol = mix(vec3(0.015), vec3(0.9, 0.88, 0.84), st);
    tRough = 0.6; tPeri = vec3(0.02); tIn = hsv(hue, 0.8, 0.7);
  } else if (th < 8.5) { // harlequin: diamonds with a gold seam
    float f1 = x * 4.0 + a * 3.0, f2 = x * 4.0 - a * 3.0;
    float sv = sin(f1 * 3.14159) * sin(f2 * 3.14159);
    float seam = 1.0 - smoothstep(0.0, 0.06, abs(sv));
    tCol = mix(hsv(hue, 0.85, 0.7), hsv(hue + 0.38, 0.8, 0.14), aastep(0.0, sv));
    tCol = mix(tCol, vec3(1.0, 0.75, 0.25), seam);
    tMetal = seam; tRough = mix(0.5, 0.25, seam); tPeri = vec3(1.0, 0.75, 0.25); tIn = hsv(hue, 0.7, 0.4);
  } else if (th < 9.5) { // gold: beaten metal
    vec4 w = worley(P * 3.0, cells * 3.0);
    tCol = mix(vec3(1.0, 0.72, 0.26), vec3(1.0, 0.56, 0.2), smoothstep(0.3, 0.8, n));
    tMetal = 1.0; tRough = 0.22 + 0.2 * n; tBump = 0.0005 * w.x * (1.0 - smoothstep(0.2, 0.6, fwidth(P.x * 3.0))); tCoat = 0.0;
    tPeri = vec3(1.0, 0.8, 0.4); tIn = vec3(0.7, 0.4, 0.1);
  } else if (th < 10.5) { // opal: milky, with colours that turn as you move
    float ndv = gNdv;
    float h = hue + 0.9 * ndv + 0.5 * n + 0.15 * pnoise(P * 4.0, cells * 4.0);
    vec3 fire = hsv(h, 0.75, 1.0);
    tCol = mix(vec3(0.8, 0.86, 0.9), fire, 0.55);
    tEmit = fire * 0.12 * (1.0 - ndv);
    tRough = 0.16; tCoat = 0.8; tPeri = vec3(0.9, 0.95, 1.0); tIn = mix(vec3(0.8), fire, 0.4);
  } else if (th < 11.5) { // glow-worm: lights that breathe in the dark
    vec4 w = worley(P * 3.0, cells * 3.0);
    float glow = smoothstep(0.3, 0.0, w.x) * step(0.35, w.z);
    float pulse = 0.55 + 0.45 * sin(T * 1.8 + w.w * 31.0);
    vec3 gc = hsv(0.42 + 0.22 * hue, 0.85, 1.0);
    float vein = 1.0 - smoothstep(0.0, 0.05, w.y - w.x);
    tCol = vec3(0.008, 0.03, 0.045) + gc * 0.15 * glow;
    tEmit = gc * (glow * pulse * 3.0 + vein * 0.25);
    tRough = 0.35; tPeri = gc; tIn = gc * 0.5;
  } else if (th < 12.5) { // tie-dye
    float r = a * 5.0 + 1.8 * n + 0.5 * sin(x * 6.2832 * 2.0 + a * 3.0);
    tCol = hsv(hue + 0.22 * floor(r) + 0.1 * fract(r), 0.85, 0.9);
    float ring = smoothstep(0.34, 0.5, abs(fract(r) - 0.5)) * (0.6 + 0.4 * pnoise(P * 5.0, cells * 5.0));
    tCol = mix(tCol, vec3(0.95, 0.93, 0.9), ring * 0.75);
    tRough = 0.7; tCoat = 0.0; tPeri = hsv(hue + 0.6, 0.8, 0.9); tIn = hsv(hue + 0.3, 0.7, 0.8);
  } else if (th < 13.5) { // ice
    vec4 w = worley(P * 2.0 + 0.4 * (n - 0.5), cells * 2.0);
    float edge = 1.0 - smoothstep(0.0, 0.12, w.y - w.x);
    tCol = mix(vec3(0.5, 0.78, 0.95) * (0.75 + 0.3 * w.z), vec3(0.95, 0.98, 1.0), edge);
    tEmit = vec3(0.1, 0.25, 0.4) * (0.25 + 0.2 * w.z);
    tRough = 0.07 + 0.25 * edge; tCoat = 1.0; tBump = 0.0005 * w.x; tPeri = vec3(0.92, 0.97, 1.0); tIn = vec3(0.3, 0.6, 0.9);
  } else if (th < 14.5) { // honeycomb
    vec4 w = worley(P * 2.0, cells * 2.0);
    float cell = smoothstep(0.03, 0.11, w.y - w.x);
    vec3 honey = hsv(0.09 + 0.03 * w.z, 0.92, 0.55 + 0.45 * w.w);
    tCol = mix(vec3(0.1, 0.04, 0.008), honey, cell);
    tEmit = honey * 0.22 * cell;
    tRough = mix(0.6, 0.14, cell); tCoat = cell; tBump = 0.0005 * cell; tPeri = vec3(0.95, 0.65, 0.1); tIn = vec3(0.9, 0.5, 0.05);
  } else if (th < 15.5) { // watermelon
    float sx = x * 9.0 + 0.22 * sin(a * 17.0 + seed) + 0.5 * (n - 0.5);
    float st = aastep(0.5, abs(fract(sx) - 0.5) * 2.0 + 0.25 * (pnoise(P * 4.0, cells * 4.0) - 0.5));
    tCol = mix(vec3(0.015, 0.14, 0.02), vec3(0.3, 0.6, 0.12), st);
    tRough = 0.3; tCoat = 0.5; tPeri = vec3(0.85, 0.95, 0.7); tIn = vec3(0.95, 0.12, 0.2);
  } else { // pixel: big square blocks from a small palette
    vec2 id = floor(P * 2.0);
    id.x = mod(id.x, cells * 2.0);
    float r1 = h12(id + seed), r2 = h12(id + seed + 5.7);
    tCol = hsv(hue + floor(r1 * 4.0) * 0.07, 0.85, 0.3 + 0.7 * floor(r2 * 3.0 + 0.5) / 3.0);
    vec2 f = abs(fract(P * 2.0) - 0.5);
    tCol *= 1.0 - 0.5 * aastep(0.45, max(f.x, f.y));
    float lit = step(0.93, h12(id + floor(T * 1.5) + 3.0));
    tEmit = tCol * lit * 1.5;
    tRough = 0.5; tPeri = hsv(hue + 0.5, 0.9, 0.9); tIn = hsv(hue + 0.5, 0.8, 0.4);
  }
}

vec3 bumpNormal(vec3 N, vec3 vpos, float h) {
  vec3 dpx = dFdx(vpos), dpy = dFdy(vpos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  vec3 g = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * N - g);
}

vec4 lookTexel(int k, int row) { return texelFetch(uLook, ivec2(k, row), 0); }

void plantSurface() {
  int row = int(vMeta.x + 0.5);
  float part = floor(vMeta.y + 0.5);
  vec4 t0 = lookTexel(0, row), t1 = lookTexel(1, row), t5 = lookTexel(5, row);
  // (the same float runs on past 1 as a dead organ shrivels away; the vertex shader does that)
  float sen = clamp(t5.x, 0.0, 1.0);
  // pitcher rows carry youth as the negative of the same float
  float pYouth = max(-t5.x, 0.0);
  vec3 brown = vec3(0.105, 0.05, 0.018);
  vec3 straw = vec3(0.42, 0.3, 0.1);
  gBump = 0.0; gTrans = 0.0; gRimK = 1.0; gAO = 1.0; gTint = vec3(0.62, 1.0, 0.3); gCoat = 0.0; gSSS = 0.3; gThick = 1.0; gSpec = 1.0; gCoatR = 0.3; gMetal = 0.0; gEmit = vec3(0.0);
  float micro = h12(floor(vPUv * vec2(900.0, 900.0)));
  if (part < 0.5) { // stem
    vec4 t7 = lookTexel(7, row);
    float age = uPlantTime - vLocal.x;
    float wood = smoothstep(t7.x, t7.x + t7.y, age);
    float streak = pnoise(vec2(vPUv.x * 10.0, vPUv.y * 60.0), 10.0);
    float fine = pnoise(vec2(vPUv.x * 24.0, vPUv.y * 260.0), 24.0);
    vec3 g = t0.rgb * (0.85 + 0.3 * streak);
    vec3 w = t1.rgb * (0.6 + 0.5 * streak + 0.3 * fine);
    gAlbedo = mix(g, w, wood);
    gAlbedo = mix(gAlbedo, brown, sen);
    // nodes: a darker, slightly corky ring where each leaf joins
    float node = vLocal.y;
    gAlbedo *= 1.0 - 0.38 * node * (0.6 + 0.4 * fine);
    gAlbedo = mix(gAlbedo, t1.rgb * 0.55, node * 0.35 * (1.0 - wood));
    gRough = mix(0.6, 0.92, wood) + 0.1 * node + 0.12 * (streak - 0.5);
    gBump = wood * 0.0004 * (streak + 0.5 * fine) + (1.0 - wood) * 0.00006 * fine;
    gRimK = 0.5;
    gAO = 1.0 - 0.3 * node;
    if (wood > 0.02) {
      // old wood: bark in long plates between dark fissures, paler where it weathers, with lichen on the oldest parts
      vec2 bp = vec2(vPUv.x * 5.0, vPUv.y * 9.0);
      float bFade = 1.0 - smoothstep(0.25, 0.7, fwidth(bp.x) + fwidth(bp.y));
      vec4 bw = worley(bp + 0.35 * (streak - 0.5), 5.0);
      float crack = (1.0 - smoothstep(0.03, 0.16, bw.y - bw.x)) * bFade;
      gAlbedo = mix(gAlbedo, gAlbedo * (0.75 + 0.6 * bw.z) + 0.03 * bw.w, wood * bFade);
      gAlbedo *= 1.0 - 0.6 * crack * wood;
      float old = smoothstep(t7.x + t7.y * 1.5, t7.x + t7.y * 4.0, age);
      float lichen = smoothstep(0.62, 0.72, pnoise(vec2(vPUv.x * 3.0 + 1.7, vPUv.y * 2.3), 3.0) + 0.1 * fine) * old;
      gAlbedo = mix(gAlbedo, vec3(0.42, 0.47, 0.36) * (0.7 + 0.5 * fine), lichen * 0.7);
      gBump += wood * (0.0009 * (1.0 - crack) * (0.6 + 0.4 * bw.z) * bFade);
      gRough = mix(gRough, 0.95, wood);
    }
  } else if (part < 1.5) { // tendril
    // midrib colour under the leaf, grading into the tendril's own colour beyond the tip
    gAlbedo = mix(lookTexel(2, row).rgb * 0.8, lookTexel(4, row).rgb, clamp(vLocal.x, 0.0, 1.0)) * (0.9 + 0.2 * pnoise(vec2(vPUv.x * 6.0, vPUv.y * 60.0), 6.0));
    gAlbedo = mix(gAlbedo, brown, smoothstep(0.1, 0.9, sen));
    gRough = mix(0.7, 0.95, sen) + 0.1 * (micro - 0.5);
    gCoat = 0.05 * (1.0 - sen);
  } else if (part < 2.5) { // leaf blade
    vec4 t2 = lookTexel(2, row);
    float s = vPUv.x * 2.0 - 1.0, as = abs(s), t = vPUv.y;
    float seed = lookTexel(3, row).a;
    float youth = t5.z;
    bool top = gl_FrontFacing;
    float n1 = pfbm(vec2(vPUv.x * 3.0, t * 14.0 + seed), 64.0);
    float n2 = 0.65 * pnoise(vec2(vPUv.x * 11.0 + seed, t * 52.0), 64.0) + 0.35 * pnoise(vec2(vPUv.x * 23.0 + seed, t * 107.0), 64.0);
    // broad patches a few centimetres across: where the blade is thicker, older, more or less in the sun
    float n0 = pnoise(vec2(vPUv.x * 1.6 + seed * 0.7, t * 3.3 + seed), 64.0);
    vec3 c = top ? t0.rgb : t1.rgb;
    // no two leaves are the same green
    c *= vec3(0.9 + 0.2 * fract(seed * 0.618), 0.94 + 0.12 * fract(seed * 1.37), 0.8 + 0.4 * fract(seed * 2.11));
    // a young leaf is paler and yellower, with a bronze cast at first; it deepens as it hardens
    c = mix(c, c * vec3(1.5, 1.45, 0.75) + vec3(0.012, 0.02, 0.0), youth * 0.65);
    c = mix(c, c * vec3(1.35, 0.9, 0.6), smoothstep(0.5, 1.0, youth) * 0.3);
    c *= 0.74 + 0.46 * n1;
    c *= 0.92 + 0.16 * n2;
    c = mix(c, c * vec3(1.2, 1.1, 0.62), clamp((n0 - 0.45) * 1.4, 0.0, 1.0) * 0.5);
    c = mix(c, c * vec3(1.25, 1.12, 0.6), smoothstep(0.7, 1.0, as) * 0.4 * (0.4 + n1));
    // midrib, long nerves running with the margin, oblique cross veins, and a fine net between them
    float mrW = 0.022 + 0.034 * (1.0 - t);
    float mr = 1.0 - smoothstep(mrW * 0.3, mrW, as);
    float lvx = as * 2.6 + 0.12 * sin(t * 9.0 + seed) + 0.25 * n0;
    float lv = (1.0 - smoothstep(0.03, 0.1, abs(fract(lvx) - 0.5))) * smoothstep(0.1, 0.28, as) * (1.0 - smoothstep(0.88, 1.0, as));
    // cross veins leave the midrib at uneven intervals, wander, and differ in strength; none is ruled
    float pvx = t * 33.0 - as * 9.0 + 2.4 * pnoise(vec2(as * 3.0, t * 8.0 + seed), 64.0) + 0.9 * n1;
    float pvFade = 1.0 - smoothstep(0.2, 0.6, fwidth(pvx));
    float pv = (1.0 - smoothstep(0.03, 0.12, abs(fract(pvx) - 0.5))) * smoothstep(0.04, 0.15, as) * pvFade * (0.15 + 0.85 * h12(vec2(floor(pvx), seed))) * (1.0 - 0.6 * smoothstep(0.45, 1.0, as));
    vec2 np = vec2(as * 11.0, t * 58.0 + seed);
    float netFade = 1.0 - smoothstep(0.035, 0.11, fwidth(np.y) + fwidth(np.x));
    float net = 0.0;
    if (netFade > 0.0) { vec4 wv = worley(np, 64.0); net = (1.0 - smoothstep(0.03, 0.14, wv.y - wv.x)) * netFade * smoothstep(0.05, 0.14, as); }
    float vein = max(lv * 0.8, pv * 0.5);
    // the veins are the leaf's own tissue: paler and yellower than the blade, not painted on. Only the midrib takes the
    // species' rib colour, and mostly underneath.
    vec3 pale = c * vec3(1.5, 1.42, 0.8) + vec3(0.015, 0.022, 0.0);
    // (on the upper face they are hardly a colour at all: they show as relief and against the light)
    c = mix(c, mix(pale, t2.rgb, top ? 0.2 : 0.42), mr * (top ? 0.62 : 0.9));
    c = mix(c, pale, vein * (top ? 0.1 : 0.32) + net * (top ? 0.04 : 0.12));
    // blemishes gather with age
    float spot = smoothstep(0.72, 0.8, pnoise(vec2(vPUv.x * 8.0 + seed, t * 27.0 + seed * 0.3), 64.0)) * (1.0 - youth) * step(0.35, fract(seed * 3.3)) * (1.0 - smoothstep(0.08, 0.25, fwidth(t * 27.0)));
    c = mix(c, vec3(0.16, 0.12, 0.05), spot * 0.26);
    c = mix(c, c * vec3(1.05, 0.72, 0.45), smoothstep(0.94, 1.0, as) * 0.6);
    // senescence starts at the tip and the margin and spreads in uneven patches; the veins hold their green longest
    float sl = clamp(sen * 2.2 - (1.0 - t) * 0.5 - (1.0 - as) * 0.3 + (0.8 * (n0 - 0.5) + 0.35 * (sen > 0.0 ? pnoise(vec2(vPUv.x * 5.0 + seed, t * 17.0), 64.0) - 0.5 : 0.0)) * smoothstep(0.0, 0.2, sen), 0.0, 1.0) * step(0.0001, sen);
    float sv = sl * (1.0 - 0.3 * vein - 0.45 * mr);
    // living tissue is never a pure hue
    c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.88);
    if (sen > 0.0) {
      // The green dulls and thins first. Then it yellows from the tip and margin, while dead spots open with yellow
      // halos, spread and join. What is left is dry: pale tan to umber, greyer than it is brown.
      float lum = dot(c, vec3(0.3, 0.59, 0.11));
      c = mix(c, mix(vec3(lum), c, 0.55) * vec3(1.06, 1.0, 0.8), smoothstep(0.0, 0.25, sen));
      c = mix(c, vec3(0.43, 0.39, 0.1) * (0.8 + 0.4 * n2), smoothstep(0.05, 0.42, sv));
      vec4 nw = worley(vec2(vPUv.x * 5.0 + seed, t * 13.0 + seed * 0.7), 64.0);
      float grow_ = sen * 1.35 * (0.35 + 0.9 * nw.z) - nw.x * 0.9 + 0.3 * sl + 0.08 * (n2 - 0.5);
      float nec = smoothstep(0.0, 0.1, grow_);
      c = mix(c, vec3(0.5, 0.43, 0.1), (smoothstep(-0.16, 0.0, grow_) - nec) * 0.6);
      float dk = max(nec, smoothstep(0.45, 0.95, sl));
      vec3 dead = mix(vec3(0.34, 0.26, 0.16), vec3(0.15, 0.095, 0.055), smoothstep(0.25, 0.8, n1)) * (0.8 + 0.4 * n2);
      // the veins of a dead leaf stand out dark
      dead *= 1.0 - 0.35 * max(vein, mr);
      c = mix(c, dead, dk);
      sl = max(sl, dk);
    }
    gAlbedo = c;
    float gl = mix(0.64, 0.46, t5.y) - 0.06 * youth;
    gRough = mix(top ? gl + 0.16 * (n2 - 0.5) + 0.1 * (n0 - 0.5) : 0.76, 0.96, smoothstep(0.2, 0.7, sl));
    // on top the veins are sunk into the leathery surface; beneath they stand proud
    // relief only where a vein is several pixels wide: narrower than that it turns into glitter
    float reliefFade = (1.0 - smoothstep(0.03, 0.1, fwidth(pvx))) * (1.0 - smoothstep(0.004, 0.012, fwidth(lvx)));
    float relief = mr * 0.0006 * (1.0 - smoothstep(0.02, 0.06, fwidth(as))) + vein * 0.00034 * reliefFade + net * 0.00008;
    // between the veins the blade is faintly quilted
    relief -= 0.00018 * (1.0 - vein) * n1 * reliefFade;
    // dead tissue is paper: it crinkles
    float crinkle = 0.0;
    if (sl > 0.0) {
      // broad buckles, and fine desiccation wrinkles that run out from the midrib toward the margin
      crinkle = sl * (pnoise(vec2(vPUv.x * 7.0 + seed, t * 31.0), 64.0) - 0.5) * (1.0 - smoothstep(0.1, 0.3, fwidth(t * 31.0)));
      float wy = t * 140.0 - as * 30.0;
      crinkle += 0.4 * sl * (pnoise(vec2(as * 9.0 + seed, wy), 64.0) - 0.5) * (1.0 - smoothstep(0.15, 0.45, fwidth(wy)));
    }
    gBump = (top ? -1.0 : 1.0) * relief + 0.00012 * (n2 - 0.5) + 0.0006 * crinkle;
    // light through the blade: most where it is thin, toward the margin and in a young leaf; ribs and veins show dark
    // Light through the blade depends on how much tissue it has to cross: least toward the margin and in a young
    // leaf, more where the blade is thick, and far more through the midrib and the veins, which show as dark lines.
    gThick = (1.05 - 0.3 * smoothstep(0.15, 1.0, as)) * (1.0 - 0.3 * youth) * (0.85 + 0.3 * n0) + 3.2 * mr + 0.4 * vein + 0.12 * net;
    gThick = mix(gThick, 0.75 + 1.6 * mr + 0.5 * vein, smoothstep(0.2, 0.8, sl));
    // a dead spot is opaque
    gThick += 0.6 * spot;
    gTrans = 1.0;
    gTint = mix(vec3(0.62, 1.0, 0.3), vec3(1.0, 0.78, 0.42), smoothstep(0.1, 0.6, sl));
    gCoat = top ? (0.05 + 0.1 * t5.y) * (1.0 - sl) : 0.0;
    gCoatR = clamp(0.2 + 0.9 * (n0 - 0.4) + 0.4 * (n2 - 0.5), 0.0, 1.0);
    // a dead leaf reflects almost nothing
    gSpec = 1.0 - 0.85 * smoothstep(0.15, 0.6, sl);
    gSSS = 0.55 * (1.0 - 0.7 * sl);
    gAO = mix(0.42, 1.0, smoothstep(0.0, 0.32, t)) * (top ? mix(0.78, 1.0, smoothstep(0.0, 0.35, as)) : 0.82);
  } else if (part > 9.5) { // flower spike
    vec4 t2 = lookTexel(2, row);
    float k = vLocal.x;
    gAlbedo = k < 0.5 ? t1.rgb : (k < 1.5 ? t0.rgb : t2.rgb);
    gAlbedo *= 0.9 + 0.2 * micro;
    gAlbedo = mix(gAlbedo, brown, sen);
    gRough = 0.55;
    gTrans = k > 0.5 && k < 1.5 ? 0.5 : 0.0;
  } else { // pitcher parts
    vec4 t2 = lookTexel(2, row), t3 = lookTexel(3, row), t4 = lookTexel(4, row), t6 = lookTexel(6, row), t7 = lookTexel(7, row);
    float kind = t0.a, cells = t1.a, seed = t3.a, contrast = t4.a * (1.0 - smoothstep(0.2, 0.85, pYouth)), aspect = t5.w, theme = floor(t7.x + 0.001), density = fract(t7.x) / 0.99;
    vec2 uvw = vLocal.xy;
    float a = uvw.y;
    float gloss = t5.y;
    vec3 c;
    gTint = vec3(1.0, 0.86, 0.5);
    if (part < 3.5) { // body
      // the markings fade out and the colour grades into the tendril where the two join
      float join = smoothstep(0.0, 0.16, a);
      // Metric coordinates: one unit is the same distance round the body as along it. Every field below is built on
      // them, so pigment gathers in patches, not in streaks drawn out along the axis like the grain of a plank.
      vec2 P = vec2(uvw.x * cells, a * cells / aspect);
      float q0 = pfbm(P + vec2(seed, seed * 0.7), cells);
      float q1 = pnoise(P * 3.0 + vec2(seed * 1.3, 4.1), cells * 3.0);
      float qf = pnoise(P * 9.0 + vec2(5.0, seed), cells * 9.0);
      // an independent field for the surface finish: where the wax bloom lies has nothing to do with the colour
      float r1 = 0.6 * pnoise(P * 2.0 + vec2(seed * 2.9 + 11.0, 7.0), cells * 2.0) + 0.4 * pnoise(P * 6.0 + vec2(3.0, seed * 1.9), cells * 6.0);
      vec2 uw = uvw + (vec2(0.05 * (q0 - 0.5), 0.07 * (q1 - 0.5)) + 0.014 * (qf - 0.5)) * join;
      float m = patternMask(kind, uw, cells, aspect, seed, density) * smoothstep(0.03, 0.2, a);
      // pigment is a concentration, never a flat fill: dense in places, thin in others, grainy at the finest scale
      m = clamp(m * (0.42 + 0.7 * smoothstep(0.2, 0.75, q0)) * (0.72 + 0.56 * q1) * (0.86 + 0.28 * qf), 0.0, 1.0);
      // and some of it lies outside the markings altogether, as a faint uneven mottle
      float mott = smoothstep(0.5, 0.86, 0.55 * q1 + 0.45 * qf) * (0.1 + 0.55 * q0) * (0.3 + 0.7 * density);
      vec3 ground = t0.rgb * mix(vec3(1.09, 1.04, 0.84), vec3(0.83, 0.93, 1.05), q0) * mix(1.1, 0.92, min(a, 1.0)) * (0.94 + 0.12 * q1);
      vec3 mark = t1.rgb * (0.66 + 0.42 * q1 + 0.26 * qf);
      c = mix(ground, mark, clamp(m * 0.86 + mott * 0.3 * (1.0 - m), 0.0, 1.0) * contrast);
      // nerves run the length of the body, unevenly spaced and of uneven strength; cross-connections join them here and there
      float nvx = uvw.x * cells * 5.0 + 0.16 * sin(a * 9.0 + seed) + 0.35 * (q1 - 0.5);
      float nvFade = (1.0 - smoothstep(0.15, 0.5, fwidth(nvx))) * join;
      float nvId = h12(vec2(mod(floor(nvx), cells * 5.0), seed));
      float nerve = (1.0 - smoothstep(0.05, 0.3 + 0.15 * nvId, abs(fract(nvx) - 0.5))) * (0.3 + 0.7 * nvId) * nvFade;
      float cvy = P.y * 2.2 + 1.6 * q0 + 3.0 * nvId;
      float cross_ = (1.0 - smoothstep(0.02, 0.1, abs(fract(cvy) - 0.5))) * step(0.55, h12(vec2(floor(cvy), floor(nvx)))) * (1.0 - smoothstep(0.1, 0.4, fwidth(cvy))) * nvFade;
      float vasc = max(nerve, 0.6 * cross_);
      // epidermis, speckling: one cellular field, sampled only when it is large enough on screen to be seen
      vec2 fq = P * 9.0 + vec2(0.0, seed);
      float fFade = 1.0 - smoothstep(0.12, 0.4, fwidth(fq.x) + fwidth(fq.y));
      float cellH = 0.5;
      if (fFade > 0.0) {
        vec4 fw = worley(fq + 0.6 * (q1 - 0.5), cells * 9.0);
        float fr = 0.07 + 0.16 * fw.z;
        float fleck = (1.0 - smoothstep(fr, fr + 0.1, fw.x)) * step(fw.w, 0.12 + 0.45 * q0 * density + 0.3 * m) * fFade * join;
        c = mix(c, mark * 0.85, fleck * 0.5 * contrast);
        // (the same cells give the skin its faint pebbling)
        cellH = mix(0.5, 1.0 - fw.x, fFade);
      }
      c = mix(c, mix(c, t1.rgb, 0.65), t5.z * smoothstep(0.25, 1.0, a + 0.2 * (q0 - 0.5)));
      // the side that faced the light is flushed
      float blush = 0.5 + 0.5 * cos((uvw.x - fract(seed * 0.37)) * 6.2832);
      c = mix(c, mix(c, t1.rgb, 0.45), blush * (0.12 + 0.3 * t5.z) * smoothstep(0.15, 0.8, a + 0.3 * (q0 - 0.5)) * contrast);
      // the vessels show as slightly darker, greener lines under the skin, not as painted stripes
      c = mix(c, c * vec3(0.88, 0.93, 0.85), vasc * 0.14);
      // the rim takes up the colour of the peristome it carries
      c = mix(c, t2.rgb, 0.3 * smoothstep(0.88, 1.0, a));
      c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.88);
      // wax bloom: a thin greyish film in patches, which is also where the surface is dullest
      float bloom = smoothstep(0.42, 0.8, r1) * join;
      c = mix(c, c * 0.9 + vec3(0.02, 0.024, 0.022), bloom * 0.5);
      c = mix(t7.yzw, c, join);
      gRough = mix(0.84, 0.6, gloss) + 0.2 * (r1 - 0.5) + 0.1 * (cellH - 0.5) + 0.06 * (qf - 0.5) - 0.04 * m * contrast;
      gBump = (0.00009 * cellH + 0.00004 * vasc + 0.00005 * (q1 - 0.5)) * join;
      // the wall is thick and opaque by the tendril and thins to a membrane under the rim; vessels and pigment stop more light
      gThick = mix(2.6, 0.9, smoothstep(0.08, 0.95, a)) * (1.0 + 0.22 * vasc + 0.6 * m * contrast) * (0.9 + 0.2 * q0);
      gTrans = 0.7;
      gAO = mix(0.72, 1.0, smoothstep(1.0, 0.9, a)) * mix(0.8, 1.0, smoothstep(0.0, 0.2, a));
      gCoat = (0.02 + 0.09 * gloss) * (1.0 - 0.8 * bloom);
      gCoatR = clamp(0.35 + 0.9 * (r1 - 0.35), 0.0, 1.0);
      gSSS = 0.6;
    } else if (part < 4.5) { // interior
      float depth = vLocal.z;
      float m = patternMask(kind, uvw, cells, aspect, seed + 5.0, density);
      c = mix(t3.rgb, t1.rgb, m * contrast * 0.55 * (1.0 - depth));
      // two tissues: a matt, glaucous waxy zone under the rim that insects cannot grip, and below it the glossy
      // digestive zone, darker and dotted with glands
      float waxy = smoothstep(0.55, 0.35, depth + 0.06 * (pnoise(vec2(uvw.x * cells * 3.0, seed), cells * 3.0) - 0.5));
      c = mix(c, c * vec3(0.86, 0.95, 1.0) + 0.035, waxy * 0.55);
      float gq = uvw.x * cells * 14.0;
      float gland = smoothstep(0.62, 0.72, pnoise(vec2(gq, a * 70.0 + seed), cells * 14.0)) * (1.0 - waxy) * (1.0 - smoothstep(0.15, 0.45, fwidth(gq)));
      c *= 1.0 - 0.45 * gland;
      c *= mix(0.05, 0.7, pow(1.0 - depth, 1.5)) * (0.75 + 0.25 * waxy);
      gRough = mix(0.22, 0.78, waxy) - 0.1 * gland;
      gBump = 0.00012 * gland;
      gRimK = 0.0;
      gAO = 0.55;
    } else if (part < 5.5) { // peristome
      float ribs = t6.a;
      float ph = vPUv.x * ribs;
      float ribFade = 1.0 - smoothstep(0.2, 0.55, fwidth(ph));
      float ribH = mix(0.5, 0.5 + 0.5 * cos(ph * 6.2832), ribFade);
      float half_ = max(1.0, floor(ribs * 0.25));
      float sm = aastep(0.5, pnoise(vec2(vPUv.x * half_ * 2.0, seed * 1.7), half_ * 2.0) * 0.8 + 0.2 * h12(vec2(mod(floor(ph), ribs), seed)));
      c = mix(t2.rgb, t4.rgb, sm * t2.a);
      float across = vPUv.y;
      c *= 0.72 + 0.28 * ribH;
      c *= 0.85 + 0.15 * sin(across * 6.2832);
      c *= 0.86 + 0.28 * pnoise(vec2(vPUv.x * 7.0 + seed, 0.5), 7.0);
      // it is the lip of the pitcher wall turned out, not a ring set on top: beneath its outer edge it runs into the
      // body's colour, and at its inner edge into the lining
      c = mix(c, t0.rgb, 0.5 * smoothstep(0.62, 0.92, across));
      c = mix(c, t3.rgb * 0.7, 0.35 * (1.0 - smoothstep(0.0, 0.1, abs(across - 0.5))));
      c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.9);
      gRough = 0.4 - 0.12 * ribH + 0.1 * (micro - 0.5);
      gBump = 0.0005 * ribH * ribFade;
      gCoat = 0.3;
    } else if (part < 6.5) { // lid top
      float m = patternMask(kind, uvw, cells, aspect, seed + 9.0, density);
      c = mix(t6.rgb, t1.rgb, m * contrast * 0.7);
      float lp = pnoise(vPUv * vec2(40.0, 60.0), 64.0);
      c *= 0.86 + 0.28 * pnoise(vPUv * vec2(5.0, 7.0) + seed, 64.0);
      gRough = mix(0.76, 0.56, gloss) + 0.14 * (lp - 0.5);
      gBump = 0.00008 * lp;
      gTrans = 0.6; gThick = 1.5;
    } else if (part < 7.5) { // lid underside
      float m = patternMask(kind == 0.0 ? 0.0 : 1.0, uvw, cells, aspect, seed + 13.0, density);
      c = mix(mix(t6.rgb, t3.rgb, 0.6), t1.rgb, m * contrast * 0.6);
      float keel = 1.0 - smoothstep(0.0, 0.06, abs(vPUv.x - 0.5));
      c *= 1.0 - 0.25 * keel;
      gRough = 0.7;
      gAO = 0.6;
      gTrans = 0.6; gThick = 1.5 + 2.0 * keel;
    } else if (part < 8.5) { // wings and fringe
      c = mix(t0.rgb, t1.rgb, 0.3 * contrast);
      gRough = 0.68;
      gTrans = 0.8; gThick = 0.7;
    } else { // fluid
      c = t3.rgb * 0.1 + vec3(0.03, 0.034, 0.012);
      gRough = 0.03;
      gCoat = 1.0;
      gSSS = 0.0;
    }
    if (theme > 0.5 && part < 8.5) {
      // a themed pitcher is painted over: its form, its joints and its life cycle stay as they are
      themePaint(theme, vec2(uvw.x * cells, a * cells / aspect), uvw.x, a, seed, cells);
      gEmit = tEmit;
      if (part < 3.5) {
        float tj = smoothstep(0.0, 0.16, a);
        c = mix(t7.yzw, tCol, tj);
        gEmit *= tj;
      } else if (part < 4.5) {
        c = tIn * mix(0.06, 0.8, pow(1.0 - vLocal.z, 1.5));
        gEmit = tIn * 0.06 * dot(tEmit, vec3(0.33));
      } else if (part < 5.5) {
        float ribFade2 = 1.0 - smoothstep(0.2, 0.55, fwidth(vPUv.x * t6.a));
        c = tPeri * (0.7 + 0.3 * mix(0.5, 0.5 + 0.5 * cos(vPUv.x * t6.a * 6.2832), ribFade2));
        gEmit = tPeri * 0.12 * min(1.0, dot(tEmit, vec3(0.5)));
      } else {
        c = tCol;
      }
      if (part < 3.5 || part > 5.5) { gRough = tRough; gBump = tBump; gCoat = tCoat; gMetal = tMetal; gCoatR = 0.1; }
    }
    if (pYouth > 0.0 && (part < 3.5 || (part > 4.5 && part < 6.5) || (part > 7.5 && part < 8.5))) {
      // a bud is plain yellow-green with a tawny down; its own colours come in from the mouth end as it inflates
      float fz = pnoise(vec2(uvw.x * cells * 9.0, a * 60.0), cells * 9.0);
      vec3 young = mix(t7.yzw, vec3(0.2, 0.26, 0.045), 0.55);
      young = mix(young, vec3(0.3, 0.15, 0.05), (0.18 + 0.3 * fz) * smoothstep(0.35, 1.0, pYouth));
      float yk = smoothstep(0.05, 0.75, pYouth + 0.25 * (1.0 - min(a, 1.0)) * pYouth);
      c = mix(c, young, yk);
      gRough = mix(gRough, 0.62, yk);
    }
    if (pYouth > 0.0) {
      // relief is sized for the full-grown pitcher; on a bud a fraction of the size it would be far too coarse
      gBump *= smoothstep(0.85, 0.15, pYouth);
    }
    // a pitcher dies back from the lid down, but in patches, yellowing before it browns and ending as paper
    float bn = 0.5, b2 = 0.5;
    if (sen > 0.0) {
      bn = pnoise(vec2(uvw.x * cells * 2.0 + seed, a * 9.0), cells * 2.0);
      b2 = pnoise(vec2(uvw.x * cells * 7.0, a * 31.0 + seed), cells * 7.0);
    }
    float sl = clamp(sen * 2.3 - (1.0 - min(a, 1.0)) * 1.3 + (0.75 * (bn - 0.5) + 0.3 * (b2 - 0.5)) * smoothstep(0.0, 0.25, sen), 0.0, 1.0);
    if (part < 8.5) {
      if (sen > 0.0) {
        // colour drains and dulls, the wall yellows, dead spots open and merge from the lid down, and the husk that
        // is left is tan to umber and wrinkled lengthwise as it dries and shrinks
        float lum = dot(c, vec3(0.3, 0.59, 0.11));
        c = mix(c, mix(vec3(lum), c, 0.5) * vec3(1.05, 1.0, 0.82), smoothstep(0.0, 0.3, sen));
        c = mix(c, mix(c, vec3(0.47, 0.4, 0.12), 0.7), smoothstep(0.0, 0.35, sl));
        vec4 nw = worley(vec2(uvw.x * cells * 1.5 + seed, a * 6.0), cells * 1.5);
        float grow_ = sen * 1.3 * (0.35 + 0.9 * nw.z) - nw.x * 0.9 + 0.35 * sl + 0.1 * (b2 - 0.5);
        float nec = smoothstep(0.0, 0.1, grow_);
        c = mix(c, vec3(0.5, 0.42, 0.12), (smoothstep(-0.15, 0.0, grow_) - nec) * 0.5);
        float dk = max(nec, smoothstep(0.45, 0.95, sl));
        vec3 dead = mix(vec3(0.33, 0.25, 0.155), vec3(0.14, 0.09, 0.055), smoothstep(0.25, 0.8, bn)) * (0.75 + 0.5 * b2);
        c = mix(c, dead, dk);
        sl = max(sl, dk);
        // drying pulls the wall into pleats along its length, coarse ones and a finer set between them
        float wq = uvw.x * cells * 9.0, wq2 = uvw.x * cells * 23.0;
        gBump += 0.0009 * sl * (pnoise(vec2(wq, a * 5.0 + seed), cells * 9.0) - 0.5) * (1.0 - smoothstep(0.12, 0.4, fwidth(wq)));
        gBump += 0.00035 * sl * (pnoise(vec2(wq2 + 2.0 * b2, a * 13.0 + seed), cells * 23.0) - 0.5) * (1.0 - smoothstep(0.12, 0.4, fwidth(wq2)));
        // dry tissue has no sheen left, and is paler along the crests where it has rubbed thin
        c = mix(c, c * 1.25 + 0.02, sl * smoothstep(0.55, 0.9, b2) * 0.5);
      }
      gRough = mix(gRough, 0.96, smoothstep(0.15, 0.6, sl));
      gCoat *= 1.0 - smoothstep(0.1, 0.5, sl);
      gSSS *= 1.0 - 0.7 * sl;
      gSpec = 1.0 - 0.85 * smoothstep(0.1, 0.6, sl);
      // the paint dies with the pitcher
      gEmit *= 1.0 - smoothstep(0.0, 0.5, sl);
      gMetal *= 1.0 - smoothstep(0.0, 0.5, sl);
      gBump += 0.0005 * sl * (b2 - 0.5) * (1.0 - smoothstep(0.1, 0.35, fwidth(a * 31.0)));
      // a husk is thin as paper and lets a dull amber light through
      if (part < 3.5 || part > 5.5) gThick = mix(gThick, 0.8, smoothstep(0.3, 0.8, sl));
    }
    gEmit *= 1.0 - smoothstep(0.15, 0.8, pYouth);
    gMetal *= 1.0 - smoothstep(0.15, 0.8, pYouth);
    gAlbedo = c;
  }
}
`;

const FRAG_COLOR = /* glsl */ `
gNdv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
plantSurface();
diffuseColor.rgb = gAlbedo * (1.0 - 0.12 * uWet);
`;
const FRAG_ROUGH = /* glsl */ `
// a misted plant is wet: darker, and it shines
float roughnessFactor = clamp(gRough * (1.0 - 0.5 * uWet), 0.04, 1.0);
`;
const FRAG_NORMAL = /* glsl */ `
if (gBump != 0.0) normal = bumpNormal(normal, -vViewPosition, gBump);
`;
const FRAG_LIGHTS_END = /* glsl */ `
{
  vec3 V = normalize(vViewPosition);
  float ndv = clamp(dot(normal, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  // dappled daylight: the sun reaches the plant through foliage outside the window, in slowly moving patches
  float dl = 1.0;
  if (uDapple > 0.0) {
    vec2 dp = vec2(dot(vWorldP, uDapX), dot(vWorldP, uDapY)) * 6.5 + 40.0;
    dp += 0.25 * sin(dp.yx * 1.9 + uDapT * 0.33) + vec2(uDapT * 0.021, 0.0);
    dl = 1.0 - uDapple * (1.0 - smoothstep(0.36, 0.6, 0.62 * pnoise(dp, 64.0) + 0.38 * pnoise(dp * 2.1 + 7.3, 64.0)));
    reflectedLight.directDiffuse *= dl;
    reflectedLight.directSpecular *= dl;
  }
  // Subsurface scattering: light entering the lit side comes out a little way round the shadow line, tinted by the
  // tissue, so nothing living ends in a hard terminator. It follows the sun's shadow, softly.
  float keyLit = mix(0.25, 1.0, gKeyShadow) * dl;
  if (gSSS > 0.0) {
    float ndl = dot(normal, uKeyDir);
    float band = clamp((ndl + 0.45) / 1.45, 0.0, 1.0);
    band = max(0.0, band * band - clamp(ndl, 0.0, 1.0));
    reflectedLight.directDiffuse += pow(gAlbedo, vec3(0.85)) * mix(vec3(1.0), gTint, 0.6) * uKeyCol * band * 0.3 * gSSS * keyLit * gAO;
  }
  // occlusion in the crown, under rims and lids: ambient light fully, direct light partly
  reflectedLight.indirectDiffuse *= gAO;
  reflectedLight.indirectSpecular *= gAO * gSpec;
  reflectedLight.directDiffuse *= mix(1.0, gAO, 0.45);
  reflectedLight.directSpecular *= gSpec;
  // Light passing through the tissue, from the window behind and from the sun. What comes out the far side has been
  // filtered by everything it crossed (Beer-Lambert): the tissue's own hue, deeper and darker the thicker it is, so a
  // thin margin glows pale and a midrib stays dark. The sun's share is cut off where something shadows the far side.
  if (gTrans > 0.0) {
    float tb = clamp(-dot(normal, uBackDir) * 0.8 + 0.2, 0.0, 1.0);
    float tk = clamp(-dot(normal, uKeyDir) * 0.9 + 0.1, 0.0, 1.0);
    // most of it leaves close to the direction it arrived in
    float vb = 0.5 + 0.5 * pow(clamp(dot(V, -uBackDir), 0.0, 1.0), 2.0);
    float vk = 0.35 + 0.65 * pow(clamp(dot(V, -uKeyDir), 0.0, 1.0), 3.0);
    float mx = max(max(gAlbedo.r, gAlbedo.g), max(gAlbedo.b, 0.02));
    vec3 hue = gAlbedo / mx;
    vec3 through = pow(hue, vec3(0.45 + 1.1 * gThick)) * exp(-0.95 * gThick) * (0.22 + 1.9 * min(mx, 0.45)) * mix(vec3(1.0), gTint, 0.5);
    reflectedLight.directDiffuse += through * gTrans * (uBackCol * tb * vb * 0.42 + uKeyCol * tk * vk * dl * mix(0.5, 1.0, gKeyShadow) * 0.6) * mix(0.6, 1.0, gAO);
  }
  // a thin clear coat (cuticle, or water after misting): a second, tight highlight from the sun on the unbumped surface
  float coat = gCoat + 0.5 * uWet * step(0.001, gRimK);
  if (coat > 0.0) {
    vec3 Hc = normalize(uKeyDir + V);
    float nh = max(dot(nonPerturbedNormal, Hc), 0.0);
    float fc = 0.04 + 0.96 * pow(1.0 - max(dot(V, Hc), 0.0), 5.0);
    // (the lobe keeps its energy: where the cuticle is duller the highlight is broader and fainter, never both)
    float ce = mix(420.0, 70.0, gCoatR);
    reflectedLight.directSpecular += uKeyCol * coat * fc * pow(nh, ce) * (ce * 0.16) * max(dot(nonPerturbedNormal, uKeyDir), 0.0) * dl * gKeyShadow * gAO;
  }
  // rim light
  float facing = clamp(dot(normal, uBackDir) * 0.5 + 0.5, 0.0, 1.0);
  reflectedLight.directSpecular += uRimCol * fres * gRimK * gSpec * (0.25 + 0.75 * facing) * (1.0 - 0.75 * gRough) * 0.7;
  totalEmissiveRadiance += gEmit;
  if (abs(vMeta.x - uSelRow) < 0.5) {
    totalEmissiveRadiance += vec3(1.0, 0.82, 0.45) * (0.05 + fres * 0.9) * (0.65 + 0.35 * sin(uPulse));
  }
}
`;

/** three's light loop, altered to remember the shadow of the shadow-casting sun for the translucency terms. */
function lightsBegin(): string {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const re = /directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \][^;]*);/;
  if (!re.test(chunk)) return chunk;
  return chunk.replace(re, '{ float sh_ = $1; gKeyShadow = min( gKeyShadow, sh_ ); directLight.color *= sh_; }');
}

export function createPlantUniforms(look: LookTable): PlantUniforms {
  return {
    uLook: { value: look.texture },
    uWindTime: { value: 0 },
    uWindAmp: { value: 0.004 },
    uPlantTime: { value: 0 },
    uSelRow: { value: -10 },
    uPulse: { value: 0 },
    uBackDir: { value: new THREE.Vector3(0, 0.3, -1).normalize() },
    uBackCol: { value: new THREE.Color(1, 1, 1) },
    uKeyDir: { value: new THREE.Vector3(0.3, 0.6, 0.7).normalize() },
    uKeyCol: { value: new THREE.Color(1, 1, 1) },
    uRimCol: { value: new THREE.Color(0.5, 0.55, 0.6) },
    uDapX: { value: new THREE.Vector3(1, 0, 0) },
    uDapY: { value: new THREE.Vector3(0, 1, 0) },
    uDapple: { value: 0 },
    uDapT: { value: 0 },
    uWet: { value: 0 },
    uDry: { value: 0 },
  };
}

function patchVertex(shader: { vertexShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + VERT_PARS)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BEGIN + '\nvLocal = aLocal; vMeta = aMeta; vPUv = uv; vWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
}

export interface PlantMaterials {
  solid: THREE.MeshStandardMaterial;
  sheet: THREE.MeshStandardMaterial;
  depth: THREE.MeshDepthMaterial;
  uniforms: PlantUniforms;
}

export function createPlantMaterials(look: LookTable): PlantMaterials {
  const uniforms = createPlantUniforms(look);
  const make = (side: THREE.Side): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0, side, envMapIntensity: 1.25 });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      patchVertex(shader);
      if (side === THREE.DoubleSide) {
        // A sheet is lit on whichever face looks at the light, but the shadow lookup is offset along the mesh normal.
        // Turn that offset toward the light, or the far face of every leaf shadows itself in a dot pattern.
        const line = 'vec3 shadowWorldNormal = transformNormalByInverseViewMatrix( transformedNormal, viewMatrix );';
        const chunk = THREE.ShaderChunk.shadowmap_vertex;
        if (chunk.includes(line)) {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform vec3 uKeyDir;')
            .replace('#include <shadowmap_vertex>', chunk.replace(line, line + '\n if ( dot( transformedNormal, uKeyDir ) < 0.0 ) shadowWorldNormal = - shadowWorldNormal;'));
        }
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
        .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NORMAL)
        .replace('#include <lights_fragment_begin>', 'gKeyShadow = 1.0;\n' + lightsBegin())
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + FRAG_LIGHTS_END);
    };
    m.customProgramCacheKey = () => 'plant-' + side;
    return m;
  };
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BEGIN + '\nvLocal = aLocal; vMeta = aMeta; vPUv = vec2(0.0);');
  };
  depth.customProgramCacheKey = () => 'plant-depth';
  return { solid: make(THREE.FrontSide), sheet: make(THREE.DoubleSide), depth, uniforms };
}
