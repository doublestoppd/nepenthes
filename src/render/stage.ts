// The three.js stage: renderer, the cloud forest, lights, mist, plant view, camera, ambient life.
//
// Budget (decided up front, for 60 fps on a recent phone with a mature plant):
//   draw calls  <= 40 colour + <= 12 shadow    (plant = 4, scene ~ 10, life = 3)
//   triangles   <= 300k plant (x2 with the shadow pass), ~15k scene
//   shadows     one 4096 x 4096 map, one directional light
//   pixels      device pixel ratio capped at 2, no post-processing passes
import * as THREE from 'three';
import type { PlantState } from '../engine/types';
import { terrainY } from '../engine/world';
import { AmbientLife } from './life';
import { CameraRig, HOME_PITCH } from './cameraRig';
import { PlantView } from './plantView';
import { type Forest, buildForest } from './forest';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import envUrl from '../assets/forest_env.hdr?url';

export interface LookSettings {
  /** key light azimuth (deg, 0 = from the viewer, negative = from the left) and elevation (deg) */
  lightAz: number;
  lightEl: number;
  /** 0..2 */
  wind: number;
  /** hour 0..24, or null to follow the clock */
  hour: number | null;
  /** depth of field, contact shading and vignette (one extra full-screen pass) */
  lens?: boolean;
  /** the "dramatic" colour grade: deeper shadows, more contrast, slightly muted colour; on unless set to false */
  drama?: boolean;
  /** true = draw at reduced quality (fewer pixels, smaller shadow map) for a slow device; off by default */
  reduced?: boolean;
  /**
   * true = full sharpness (up to three device pixels per point) and no frame-rate limit. Off by default: a phone run
   * flat out like that heats up within a minute and then throttles itself to half speed.
   */
  maxQuality?: boolean;
}
export const DEFAULT_LOOK: LookSettings = { lightAz: -58, lightEl: 50, wind: 1, hour: null };

const C = (h: number) => new THREE.Color(h);
const lerpC = (a: THREE.Color, b: THREE.Color, t: number, out: THREE.Color) => out.copy(a).lerp(b, t);
const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** What the plant reflects until the photographed forest has loaded: bright cloud above, dark green below. */
function buildEnvScene(): THREE.Scene {
  const s = new THREE.Scene();
  const half = (y: number, c: THREE.Color): void => {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    q.position.y = y;
    q.rotation.x = Math.PI / 2;
    s.add(q);
  };
  half(6, new THREE.Color(2.2, 2.4, 2.4));
  half(-3, new THREE.Color(0.12, 0.2, 0.08));
  return s;
}

/**
 * The lens pass: one full-screen shader that does depth of field, contact shading and a slight vignette, then the tone
 * mapping the renderer would otherwise have done.
 */
const POST_FRAG = /* glsl */ `
uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uPx;
uniform float uNear; uniform float uFar; uniform float uFocus; uniform float uBlur; uniform float uTanHalf; uniform float uH; uniform float uLens;
varying vec2 vUv;
float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).x; return uNear * uFar / (uFar - d * (uFar - uNear)); }
// Circle of confusion in pixels. Only what lies behind the plant is ever blurred: the plant is half a metre deep, and
// at a close view a pitcher hanging toward the camera would otherwise fall outside a thin focal band. So nothing in
// front of the focal plane blurs, and behind it everything stays sharp to the back of the plant.
float coc(float z) {
  float band = max(0.14 * uFocus + 0.05, 0.3);
  float off = max(0.0, z - uFocus - band);
  return min(uH * 0.006, uBlur * uH * 0.012 * off / (z * uTanHalf * 2.0 + 0.2));
}
// brightness as the eye sees it after tone mapping, so a bright edge counts no more than a dim one
float fxl(vec3 c) { c = c / (1.0 + c); return sqrt(dot(c, vec3(0.299, 0.587, 0.114))); }
uniform float uDrama;
uniform vec3 uFogCol; uniform float uFogK; uniform vec3 uCamPos; uniform vec3 uCamX; uniform vec3 uCamY; uniform vec3 uCamZ; uniform float uAspect; uniform float uTime; uniform vec3 uSunDir;
float fh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fn(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fh(i), fh(i + vec3(1,0,0)), f.x), mix(fh(i + vec3(0,1,0)), fh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(fh(i + vec3(0,0,1)), fh(i + vec3(1,0,1)), f.x), mix(fh(i + vec3(0,1,1)), fh(i + vec3(1,1,1)), f.x), f.y), f.z); }
// The cloud the forest stands in. Mist thickens with distance and drifts in slow wisps; the air close round what the
// camera is looking at stays clear, as it would to someone standing there, so the plant is never lost in it.
vec3 mist(vec3 col, float z) {
  if (uFogK <= 0.0) return col;
  vec2 nd = vUv * 2.0 - 1.0;
  vec3 ray = uCamZ + uCamX * nd.x * uTanHalf * uAspect + uCamY * nd.y * uTanHalf;
  float L = z * length(ray);
  vec3 rd = normalize(ray);
  float clear = 0.9 * uFocus + 0.4;
  float Lf = max(0.0, L - clear);
  vec3 pm = uCamPos + rd * (clear + min(Lf, 14.0) * 0.5);
  float wisp = fn(pm * 0.4 + vec3(uTime * 0.05, 0.0, uTime * 0.03)) * 0.65 + fn(pm * 1.2 - vec3(uTime * 0.04, uTime * 0.012, 0.0)) * 0.35;
  float f = 1.0 - exp(-uFogK * Lf * (0.3 + 1.4 * wisp));
  float sun = pow(max(0.0, dot(rd, uSunDir)), 5.0);
  return mix(col, uFogCol * (1.0 + 0.35 * max(0.0, rd.y) + 0.5 * sun), f);
}
// The "dramatic" colour grade, applied to the finished picture: more contrast with deep shadows, colour held back a
// little, and a cool cast in the dark parts.
vec3 grade(vec3 c) {
  if (uDrama <= 0.0) return c;
  c = clamp(c, 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.8 * uDrama);
  c = max(vec3(0.0), (c - 0.03 * uDrama) / (1.0 - 0.03 * uDrama));
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.0 - 0.12 * uDrama);
  c += uDrama * vec3(-0.014, 0.004, 0.02) * (1.0 - l) * smoothstep(0.0, 0.25, l);
  return c;
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  if (uLens < 0.5) {
    gl_FragColor = vec4(mist(texture2D(tColor, vUv).rgb, viewZ(vUv)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  gl_FragColor.rgb = grade(gl_FragColor.rgb);
    return;
  }
  float z = viewZ(vUv);
  float c0 = coc(z);
  float rot = ign(vUv / uPx) * 6.2832;
  vec3 col;
  if (c0 < 0.6) {
    // Edge smoothing for what is in focus. Multisampling already smooths the outlines of shapes; this also calms the
    // stair-steps and crawling it cannot reach: shadow edges, thin bright lines, fine patterns. It looks for the
    // direction of the edge through a pixel and averages a short way along it.
    vec3 m = texture2D(tColor, vUv).rgb;
    float lm = fxl(m);
    float la = fxl(texture2D(tColor, vUv + vec2(-0.5, -0.5) * uPx).rgb), lb = fxl(texture2D(tColor, vUv + vec2(0.5, -0.5) * uPx).rgb);
    float lc = fxl(texture2D(tColor, vUv + vec2(-0.5, 0.5) * uPx).rgb), ld = fxl(texture2D(tColor, vUv + vec2(0.5, 0.5) * uPx).rgb);
    float lmin = min(lm, min(min(la, lb), min(lc, ld))), lmax = max(lm, max(max(la, lb), max(lc, ld)));
    if (lmax - lmin < max(0.03, lmax * 0.1)) {
      col = m;
    } else {
      vec2 dir = vec2(-((la + lb) - (lc + ld)), (la + lc) - (lb + ld));
      float red = max((la + lb + lc + ld) * 0.03125, 0.0078);
      dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -6.0, 6.0) * uPx;
      vec3 r1 = 0.5 * (texture2D(tColor, vUv - dir * 0.1667).rgb + texture2D(tColor, vUv + dir * 0.1667).rgb);
      vec3 r2 = 0.5 * r1 + 0.25 * (texture2D(tColor, vUv - dir * 0.5).rgb + texture2D(tColor, vUv + dir * 0.5).rgb);
      float l2 = fxl(r2);
      col = (l2 < lmin || l2 > lmax) ? r1 : r2;
    }
  } else {
    vec3 acc = texture2D(tColor, vUv).rgb; float wsum = 1.0;
    for (int i = 0; i < 12; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / 12.0), a = fi * 2.39996 + rot;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * r * c0 * uPx;
      // a sharp thing in front must not smear into the blur behind it
      float w = smoothstep(0.0, 1.5, coc(viewZ(uv)) - r * c0 * 0.6 + 1.0);
      acc += texture2D(tColor, uv).rgb * w; wsum += w;
    }
    col = acc / wsum;
  }
  // contact shading: darken where nearby surfaces stand a little in front, as in creases and where parts touch
  float px = uH / (z * uTanHalf * 2.0);
  float rad = clamp(0.022 * px, 3.0, 40.0);
  float occ = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i) + 0.5;
    float a = fi * 2.39996 + rot, r = sqrt(fi / 6.0) * rad;
    float dz = z - viewZ(vUv + vec2(cos(a), sin(a)) * r * uPx);
    occ += smoothstep(0.003, 0.02, dz) * (1.0 - smoothstep(0.05, 0.12, dz));
  }
  col *= 1.0 - 0.68 * (occ / 6.0) * (1.0 - smoothstep(4.0, 10.0, c0));
  col = mist(col, z);
  vec2 v = vUv - 0.5;
  col *= 1.0 - 0.32 * smoothstep(0.25, 0.95, dot(v, v) * 2.0);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = grade(gl_FragColor.rgb);
}`;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly plant = new PlantView();
  readonly life = new AmbientLife();
  private overlayScene = new THREE.Scene();
  readonly forest: Forest;
  private hemi = new THREE.HemisphereLight(0xffffff, 0x554433, 0.7);
  private key = new THREE.DirectionalLight(0xffffff, 2);
  private back = new THREE.DirectionalLight(0xffffff, 1);
  private time = 0;
  private lastWetT = 0;
  /** How wet the plant is, 1 just after misting; dries over most of a minute. */
  wet = 0;
  /** How thirsty the plant is, 0..1: its leaves wilt with it. Eased so it never snaps. */
  dry = 0;
  private dryNow = 0;
  daylight = 1;
  /** the photographed environment is brighter than the drawn one it replaces */
  private envGain = 1;
  hour = 12;
  look: LookSettings = { ...DEFAULT_LOOK };
  fps = 60;
  private fpsAcc = 0;
  private lastFrameMs = 0;
  private fpsN = 0;
  private tmp = new THREE.Color();
  private ray = new THREE.Raycaster();
  // lens pass
  private rt: THREE.WebGLRenderTarget | null = null;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;
  /** Fraction of the full resolution being drawn: 1 unless the user has ticked "Reduce quality". Never changed automatically. */
  get resScale(): number {
    return this.look.reduced ? 0.6 : 1;
  }
  private lastW = 0;
  private lastH = 0;
  private started = false;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = // no antialiasing on the canvas itself: the scene is always drawn into one antialiased off-screen buffer and copied
    // across, so a second set of samples on the canvas would only be paid for and thrown away
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(this.wantedPixelRatio());
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = String((dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? 'unknown');
    this.softwareGpu = /swiftshader|llvmpipe|software|basic render/i.test(this.gpu);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = C(0x0c0d10);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(buildEnvScene(), 0.03).texture;
    pmrem.dispose();
    // A photographed forest (Poly Haven "Mossy Forest", CC0) takes over as the environment once it has loaded: real
    // sky, trunks and moss to reflect. The drawn one above stays if it never arrives.
    new HDRLoader().load(envUrl, (hdr) => {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      const gen = new THREE.PMREMGenerator(this.renderer);
      const old = this.scene.environment;
      this.scene.environment = gen.fromEquirectangular(hdr).texture;
      this.envGain = 0.55;
      old?.dispose();
      hdr.dispose();
      gen.dispose();
    });

    // if the browser takes the graphics context away (memory pressure on a phone), let it be given back and rebuild
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      this.rt?.dispose();
      this.rt = null;
      this.lastW = this.lastH = 0;
      this.resize();
    });
    this.renderer.info.autoReset = false;
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, uPx: { value: new THREE.Vector2() },
        uNear: { value: 0.05 }, uFar: { value: 30 }, uFocus: { value: 2 }, uBlur: { value: 0.45 }, uTanHalf: { value: 0.3 }, uH: { value: 800 }, uLens: { value: 1 }, uDrama: { value: 1 },
        uFogCol: { value: new THREE.Color() }, uFogK: { value: 0.05 }, uCamPos: { value: new THREE.Vector3() }, uCamX: { value: new THREE.Vector3() }, uCamY: { value: new THREE.Vector3() },
        uCamZ: { value: new THREE.Vector3() }, uAspect: { value: 1 }, uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: POST_FRAG,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat);
    quad.frustumCulled = false;
    this.postScene.add(quad);
    this.forest = buildForest();
    this.scene.add(this.forest.group, this.plant.group, this.life.group);
    this.overlayScene.add(this.life.overlay);
    this.scene.add(this.hemi, this.key, this.key.target, this.back, this.back.target);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(4096, 4096);
    const sc = this.key.shadow.camera;
    sc.left = -1.45;
    sc.right = 1.45;
    sc.top = 1.6;
    sc.bottom = -1.5;
    sc.near = 0.5;
    sc.far = 9;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.0025;
    this.key.shadow.radius = 3.4;
    this.key.target.position.set(0, 0.1, -0.1);
    this.back.target.position.set(0, 0.2, 0);

    this.rig = new CameraRig(canvas);
    this.rig.groundAt = terrainY;
    this.resize();
    this.rig.frameAll(true);
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    // Resizing a canvas clears it, so do it only when the size really changed (phones fire resize while the address
    // bar slides), and draw again at once so no blank frame is ever shown.
    if (w === this.lastW && h === this.lastH) return;
    this.lastW = w;
    this.lastH = h;
    this.renderer.setSize(w, h, false);
    this.rig.resize(w, h);
    if (this.started) this.draw();
  }

  /** Fit the camera's limits to the plant's current size (its reach is taken all round, since the camera circles it). */
  setPlantBounds(st: PlantState, t: number): void {
    let top = 0.35, tipY = 0.2, wide = 0.2;
    for (const a of st.axes) for (const n of a.nodes) {
      if (n.bornAt > t) continue;
      if (n.pos[1] > top) top = n.pos[1];
      tipY = Math.max(tipY, n.pos[1]);
      wide = Math.max(wide, Math.hypot(n.pos[0], n.pos[2]));
      const l = n.leaf;
      if (l && l.bornAt <= t && l.shedAt > t) {
        const k = Math.min(1, (t - l.bornAt) / Math.max(1, l.growDays));
        tipY = Math.max(tipY, l.anchor[1] + l.dir[1] * l.shape.length * k);
        wide = Math.max(wide, Math.hypot(l.anchor[0] + l.dir[0] * l.shape.length * k, l.anchor[2] + l.dir[2] * l.shape.length * k));
      }
    }
    // the whole-plant view frames the plant and the moss it stands in; a little of the widest leaves may run off
    const hw = Math.max(0.3, wide * 0.9 + 0.03);
    this.rig.home = { minX: -hw, maxX: hw, minY: -0.1, maxY: Math.max(0.5, tipY + 0.1) };
    // a plant lying on the ground is looked down on, so its depth, not its height, fills the picture from top to bottom
    if (st.params.support === 0) this.rig.home = { minX: -hw, maxX: hw, minY: -0.6 * wide - 0.08, maxY: 0.6 * wide + 0.22 };
    this.forest.setSupport(st.params.support !== 0);
    const bx = st.params.support !== 0 ? 0.58 : 1;
    this.rig.homePitch = st.params.support !== 0 ? HOME_PITCH : 0.55;
    this.rig.bounds = { minX: -bx, maxX: bx, minY: -0.45, maxY: Math.max(1.6, top + 0.3) };
    this.rig.floorY = -0.9;
    this.rig.focusBox = { minX: -0.34, maxX: 0.34, minY: -0.05, maxY: Math.max(0.3, top + 0.05) };
  }

  private applyTimeOfDay(): void {
    const now = new Date();
    const h = this.look.hour ?? now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
    this.hour = h;
    const elev = Math.sin((Math.PI * (h - 6)) / 12);
    const day = sstep(-0.22, 0.14, elev);
    const warm = 1 - sstep(0.05, 0.5, elev);
    this.daylight = day;
    const T = this.tmp;
    // sun, seen through the window behind the plant
    const sweep = Math.cos((Math.PI * (h - 6)) / 12);
    const sun = new THREE.Vector3(-sweep * 0.75, Math.max(elev, -0.2) * 0.85 + 0.08, -0.8).normalize();
    const sunCol = lerpC(C(0xfff3df), C(0xff9d52), warm, new THREE.Color()).multiplyScalar(day);
    // the sun through the cloud: soft, but still from one side, so the plant has a lit and a shaded side
    const az = (this.look.lightAz * Math.PI) / 180, el = (this.look.lightEl * Math.PI) / 180;
    const kd = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.key.position.copy(this.key.target.position).addScaledVector(kd, 4);
    lerpC(C(0x8ea6ff), lerpC(C(0xfff0dc), C(0xffb070), warm, T), day, this.key.color);
    this.key.intensity = 0.9 + 2.85 * day;
    // brighter cloud behind: rim and translucency
    this.back.position.copy(this.back.target.position).addScaledVector(sun.clone().setY(Math.max(0.25, sun.y)), 4);
    lerpC(C(0x7f9cff), sunCol.clone().multiplyScalar(1 / Math.max(day, 0.001)), day, this.back.color);
    const backFull = 0.3 + 2.4 * day;
    this.back.intensity = 0.1 + 0.4 * day;
    // the cloud lights everything from all round; the moss below sends up green
    lerpC(C(0x4a64a0), lerpC(C(0xdce8e6), C(0xe6d6cc), warm, T), day, this.hemi.color);
    lerpC(C(0x101a22), C(0x3a4a26), day, this.hemi.groundColor);
    this.hemi.intensity = 0.34 + 0.32 * day;
    this.scene.environmentIntensity = (0.15 + 0.2 * day) * this.envGain;
    this.renderer.toneMappingExposure = 1.25 - 0.33 * day;
    // the cloud and the mist
    const s = this.forest.sky;
    lerpC(C(0x1c2a44), lerpC(C(0xe6ecea), C(0xdccfc6), warm, T), day, s.uTop.value);
    lerpC(C(0x16233a), lerpC(C(0xb4c2be), C(0xb9aaa0), warm, T), day, s.uHorizon.value);
    const pu = this.postMat.uniforms;
    (pu.uFogCol!.value as THREE.Color).copy(s.uHorizon.value).multiplyScalar(0.55 + 0.25 * day);
    (pu.uSunDir!.value as THREE.Vector3).copy(sun);
    // plant shader lights (view space)
    const u = this.plant.mats.uniforms;
    const view = this.rig.camera.matrixWorldInverse;
    u.uBackDir.value.copy(this.back.position).sub(this.back.target.position).normalize().transformDirection(view);
    u.uKeyDir.value.copy(kd).transformDirection(view);
    u.uBackCol.value.copy(this.back.color).multiplyScalar(backFull);
    u.uKeyCol.value.copy(this.key.color).multiplyScalar(this.key.intensity);
    u.uRimCol.value.copy(this.back.color).multiplyScalar(0.2 + 1.15 * day);
    // light falls through the canopy in soft moving patches
    u.uDapX.value.set(kd.z, 0, -kd.x).normalize();
    u.uDapY.value.crossVectors(kd, u.uDapX.value).normalize();
    u.uDapple.value = 0.35 * day;
    u.uDapT.value = this.time;
    this.wet = Math.max(0, this.wet - Math.max(0, this.time - this.lastWetT) / 45);
    this.lastWetT = this.time;
    u.uWet.value = Math.min(1, this.wet);
  }

  /** Direction toward the light the plant grows to (key light blended with the lamp overhead). */
  growLightDir(): [number, number, number] {
    const az = (this.look.lightAz * Math.PI) / 180, el = (this.look.lightEl * Math.PI) / 180;
    const v = new THREE.Vector3(Math.sin(az) * Math.cos(el) * 0.5, Math.sin(el) * 0.5 + 0.75, Math.cos(az) * Math.cos(el) * 0.5).normalize();
    return [v.x, v.y, v.z];
  }

  /** Device pixels per point: two normally, up to the screen's full three at maximum quality. */
  private wantedPixelRatio(): number {
    return Math.min(this.look.maxQuality ? 3 : 2, window.devicePixelRatio || 1);
  }

  frame(dt: number, st: PlantState, viewTime: number, selectedRow: number): void {
    if (this.renderer.getPixelRatio() !== this.wantedPixelRatio()) {
      this.renderer.setPixelRatio(this.wantedPixelRatio());
      this.lastW = this.lastH = 0;
      this.resize();
    }
    this.time += dt;
    // the frame rate is measured on the real clock: the time step handed in is capped, which would hide a crawl
    const nowMs = performance.now();
    const real = this.lastFrameMs ? (nowMs - this.lastFrameMs) / 1000 : dt;
    this.lastFrameMs = nowMs;
    this.fpsAcc += real;
    this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
    }
    this.rig.update(dt);
    // From a distance the plant is built with about half the triangles; closer than about a metre and a quarter it
    // gets every facet back (the two thresholds are apart so that it does not flip back and forth at the border).
    const dCam = this.rig.distance;
    if (this.diagDetail >= 0) this.plant.detail = this.diagDetail;
    else if (this.look.maxQuality || dCam < 1.15) this.plant.detail = 0;
    else if (dCam > 1.45) this.plant.detail = 1;
    this.plant.update(st, viewTime, this.time);
    const u = this.plant.mats.uniforms;
    u.uWindTime.value = this.time;
    u.uWindAmp.value = 0.0038 * this.look.wind;
    u.uSelRow.value = selectedRow;
    u.uPulse.value = this.time * 4;
    this.dryNow += (this.dry - this.dryNow) * Math.min(1, dt * 0.8);
    u.uDry.value = this.dryNow;
    this.applyTimeOfDay();
    this.forest.update(this.time, this.look.wind);
    const hover: THREE.Vector3[] = [];
    for (const s of this.plant.spots.values()) if (viewTime > s.pitcher.openAt && viewTime < s.pitcher.dieAt) hover.push(new THREE.Vector3(...s.anchors.mouth));
    this.life.update(dt, this.time, hover, this.daylight);
    this.draw();
  }

  /** Render the scene, through the lens pass when it is on. */
  private draw(): void {
    this.renderer.info.reset();
    this.started = true;
    const lens = this.look.lens !== false;
    // quality is whatever the user chose and nothing here ever changes it by itself: full by default
    const shadowSize = this.look.reduced ? 2048 : 4096;
    if (this.key.shadow.mapSize.x !== shadowSize) {
      this.key.shadow.mapSize.set(shadowSize, shadowSize);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    // Reduced quality changes only this off-screen buffer, never the canvas: the last pass stretches it to fit.
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    size.set(Math.max(2, Math.round(size.x * this.resScale)), Math.max(2, Math.round(size.y * this.resScale)));
    if (!this.rt) {
      this.rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: this.samples, depthBuffer: true });
      this.rt.depthTexture = new THREE.DepthTexture(size.x, size.y);
    } else if (this.rt.width !== size.x || this.rt.height !== size.y) {
      this.rt.setSize(size.x, size.y);
    }
    const cam = this.rig.camera;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(null);
    const u = this.postMat.uniforms;
    u.tColor!.value = this.rt.texture;
    u.tDepth!.value = this.rt.depthTexture;
    (u.uPx!.value as THREE.Vector2).set(1 / size.x, 1 / size.y);
    u.uNear!.value = cam.near;
    u.uFar!.value = cam.far;
    // focus on the point the camera circles: the plant stays sharp, the ground far behind falls away
    u.uFocus!.value = Math.max(0.05, this.rig.distance);
    u.uTanHalf!.value = Math.tan((cam.fov * Math.PI) / 360);
    u.uH!.value = size.y;
    u.uLens!.value = lens ? 1 : 0;
    u.uFogK!.value = this.diagNoMist ? 0 : 0.05;
    u.uAspect!.value = cam.aspect;
    u.uTime!.value = this.time;
    (u.uCamPos!.value as THREE.Vector3).copy(cam.position);
    cam.matrixWorld.extractBasis(u.uCamX!.value as THREE.Vector3, u.uCamY!.value as THREE.Vector3, u.uCamZ!.value as THREE.Vector3);
    (u.uCamZ!.value as THREE.Vector3).negate();
    // (full strength by day; eased at night, where the picture is dark already and would otherwise sink into black)
    u.uDrama!.value = this.look.drama === false ? 0 : 0.3 + 0.7 * this.daylight;
    this.renderer.render(this.postScene, this.postCam);
    // the dust motes go on top of the finished picture, untouched by the lens
    this.renderer.autoClear = false;
    this.renderer.render(this.overlayScene, cam);
    this.renderer.autoClear = true;
  }

  /** set by the device measurement to see what the mist costs */
  diagNoMist = false;
  /** tests: force the plant's level of detail (0 or 1); -1 leaves it to the camera's distance */
  diagDetail = -1;
  private readonly samples = 4;
  /** Name of the graphics processor as the browser reports it, and whether it is a software one. */
  readonly gpu: string;
  readonly softwareGpu: boolean;
  /** size of the picture being rendered, before it is stretched to the canvas */
  renderSize(): [number, number] {
    return this.rt ? [this.rt.width, this.rt.height] : [0, 0];
  }

  /** Pitcher under a screen point, or null. Tests rays against each pitcher's body spheres. */
  pick(clientX: number, clientY: number, t: number): number | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.rig.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    let best: number | null = null, bestT = 1e9;
    const c = new THREE.Vector3();
    for (const s of this.plant.spots.values()) {
      if (t < s.pitcher.startAt) continue;
      const H = s.pitcher.shape.height;
      let rmax = 0;
      for (const pr of s.pitcher.shape.profile) rmax = Math.max(rmax, pr);
      const rad = Math.max(0.012, rmax * H * 1.15);
      for (let i = 0; i <= 3; i++) {
        c.set(s.base[0], s.base[1] + H * (0.2 + 0.27 * i), s.base[2]);
        c.x += (s.anchors.mouth[0] - s.base[0]) * (i / 3);
        c.z += (s.anchors.mouth[2] - s.base[2]) * (i / 3);
        const oc = c.clone().sub(o);
        const tc = oc.dot(d);
        const d2 = oc.lengthSq() - tc * tc;
        if (tc > 0 && d2 < rad * rad && tc < bestT) {
          bestT = tc;
          best = s.pitcher.id;
        }
      }
    }
    return best;
  }

  info(): { calls: number; triangles: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }

  /** Render one frame and return it as a PNG data URL. */
  photo(): string {
    this.draw();
    return this.canvas.toDataURL('image/png');
  }
}
