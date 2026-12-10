// The three.js stage: renderer, room, lights, plant view, camera, ambient life.
//
// Budget (decided up front, for 60 fps on a recent phone with a mature plant):
//   draw calls  <= 40 colour + <= 12 shadow    (plant = 4, room ~ 18, life = 3)
//   triangles   <= 300k plant (x2 with the shadow pass), ~25k room
//   shadows     one 4096 x 4096 map, one directional light
//   pixels      device pixel ratio capped at 2, no post-processing passes
import * as THREE from 'three';
import type { PlantState } from '../engine/types';
import { WORLD } from '../engine/world';
import { AmbientLife } from './life';
import { CameraRig } from './cameraRig';
import { PlantView } from './plantView';
import { type Room, buildRoom } from './room';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import envUrl from '../assets/room_env.hdr?url';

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
}
export const DEFAULT_LOOK: LookSettings = { lightAz: -58, lightEl: 50, wind: 1, hour: null };

const C = (h: number) => new THREE.Color(h);
const lerpC = (a: THREE.Color, b: THREE.Color, t: number, out: THREE.Color) => out.copy(a).lerp(b, t);
const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * What the plant reflects: a dim room with the bright window behind it, the lamp overhead and a
 * soft wall of bounce light in front. Rendered once into the environment map.
 */
function buildEnvScene(): THREE.Scene {
  const s = new THREE.Scene();
  const basic = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide });
  const plane = (w: number, h: number, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0) => {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    q.position.set(x, y, z);
    q.rotation.set(rx, ry, 0);
    s.add(q);
  };
  const wall = basic(0.34, 0.37, 0.33);
  plane(8, 5, wall, 0, 0.5, -2.6);
  plane(8, 5, basic(0.42, 0.42, 0.4), 0, 0.5, 4);
  plane(8, 5, wall, -4, 0.5, 0, 0, Math.PI / 2);
  plane(8, 5, wall, 4, 0.5, 0, 0, Math.PI / 2);
  plane(8, 8, basic(0.5, 0.5, 0.48), 0, 3, 0, Math.PI / 2);
  plane(8, 8, basic(0.3, 0.2, 0.12), 0, -2, 0, Math.PI / 2);
  // the window: sky above, foliage below
  plane(2.2, 1.7, basic(4, 4.6, 5.6), 0, 1.5, -2.55);
  plane(2.2, 1.3, basic(1.6, 2.6, 1.0), 0, 0.0, -2.55);
  // the lamp
  plane(0.7, 0.7, basic(10, 8.5, 6.5), 0, 2.9, 0.4, Math.PI / 2);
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
  return min(uH * 0.011, uBlur * uH * 0.012 * off / (z * uTanHalf * 2.0 + 0.2));
}
// brightness as the eye sees it after tone mapping, so a bright edge counts no more than a dim one
float fxl(vec3 c) { c = c / (1.0 + c); return sqrt(dot(c, vec3(0.299, 0.587, 0.114))); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  if (uLens < 0.5) {
    gl_FragColor = vec4(texture2D(tColor, vUv).rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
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
  vec2 v = vUv - 0.5;
  col *= 1.0 - 0.32 * smoothstep(0.25, 0.95, dot(v, v) * 2.0);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly plant = new PlantView();
  readonly life = new AmbientLife();
  readonly room: Room;
  private hemi = new THREE.HemisphereLight(0xffffff, 0x554433, 0.7);
  private key = new THREE.DirectionalLight(0xffffff, 2);
  private back = new THREE.DirectionalLight(0xffffff, 1);
  private lampLight = new THREE.SpotLight(0xffe2c0, 0, 4, 0.75, 0.7, 1.4);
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
  private fog = new THREE.FogExp2(0x9fb0a8, 0.032);
  // lens pass
  private rt: THREE.WebGLRenderTarget | null = null;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;
  // adaptive resolution
  /** false in demo mode, so screenshots are always full resolution */
  adaptive = true;
  /** current fraction of the full pixel ratio, 0.6..1 */
  resScale = 1;
  private slowT = 0;
  private fastT = 0;
  private retry = 10;
  private lastW = 0;
  private lastH = 0;
  private started = false;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = // no antialiasing on the canvas itself: the scene is always drawn into one antialiased off-screen buffer and copied
    // across, so a second set of samples on the canvas would only be paid for and thrown away
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    // up to three device pixels per point: the full resolution of a current phone screen
    this.renderer.setPixelRatio(Math.min(3, window.devicePixelRatio || 1));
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
    // A photographed room (Poly Haven "Lebombo", CC0) takes over as the environment once it has loaded: real windows,
    // walls and floor to reflect. The drawn one above stays if it never arrives.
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

    this.scene.fog = this.fog;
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
        uNear: { value: 0.05 }, uFar: { value: 30 }, uFocus: { value: 2 }, uBlur: { value: 1 }, uTanHalf: { value: 0.3 }, uH: { value: 800 }, uLens: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: POST_FRAG,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat);
    quad.frustumCulled = false;
    this.postScene.add(quad);
    this.room = buildRoom(this.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(this.room.group, this.plant.group, this.life.group);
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
    this.key.shadow.radius = 2.6;
    this.key.target.position.set(0, 0.1, -0.1);
    this.back.target.position.set(0, 0.2, 0);
    this.lampLight.position.copy(this.room.lampPos);
    this.lampLight.target.position.set(0, -0.2, 0);
    this.scene.add(this.lampLight, this.lampLight.target);

    this.rig = new CameraRig(canvas);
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
    // A large desktop canvas has several times the pixels of a phone. Start it at about 3.3 megapixels; if the machine
    // has headroom the adaptive resolution raises it from there.
    if (this.adaptive) this.resScale = Math.min(this.resScale, Math.max(this.minScale(), Math.round(Math.sqrt(3.3e6 / this.fullPixels()) * 20) / 20));
    this.rig.resize(w, h);
    if (this.started) this.draw();
  }

  /** Fit the pan/zoom limits to the plant's current height. */
  setPlantBounds(st: PlantState, t: number): void {
    let top = 0.35, tipY = 0.2, wide = 0.2;
    for (const a of st.axes) for (const n of a.nodes) {
      if (n.bornAt > t) continue;
      if (n.pos[1] > top) top = n.pos[1];
      tipY = Math.max(tipY, n.pos[1]);
      wide = Math.max(wide, Math.abs(n.pos[0]));
      const l = n.leaf;
      if (l && l.bornAt <= t && l.shedAt > t) {
        const k = Math.min(1, (t - l.bornAt) / Math.max(1, l.growDays));
        tipY = Math.max(tipY, l.anchor[1] + l.dir[1] * l.shape.length * k);
        wide = Math.max(wide, Math.abs(l.anchor[0] + l.dir[0] * l.shape.length * k));
      }
    }
    // the whole-plant view frames the plant and its pot, not the room; a little of the widest leaves may run off
    const hw = Math.max(0.3, wide * 0.9 + 0.03);
    this.rig.home = { minX: -hw, maxX: hw, minY: WORLD.shelfY - 0.07, maxY: Math.max(0.5, tipY + 0.1) };
    this.rig.bounds = { minX: -0.62, maxX: 0.62, minY: WORLD.floorY - 0.04, maxY: Math.max(1.6, top + 0.3) };
    this.rig.focusBox = { minX: -0.34, maxX: 0.34, minY: -0.8, maxY: Math.max(0.3, top + 0.05) };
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
    this.room.roomUniforms.uSunDir.value.copy(sun);
    this.room.roomUniforms.uSunCol.value.copy(sunCol).multiplyScalar(5);
    // key light from the room side: carries the shadows
    const az = (this.look.lightAz * Math.PI) / 180, el = (this.look.lightEl * Math.PI) / 180;
    const kd = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.key.position.copy(this.key.target.position).addScaledVector(kd, 4);
    lerpC(C(0x8ea6ff), lerpC(C(0xffe6c4), C(0xffa862), warm, T), day, this.key.color);
    // the sun does the work by day: strong, warm and from one side, with little fill, so the plant has a lit and a shaded side
    this.key.intensity = 0.4 + 5.6 * day;
    // window light from behind: rim and translucency
    this.back.position.copy(this.back.target.position).addScaledVector(sun.clone().setY(Math.max(0.25, sun.y)), 4);
    lerpC(C(0x7f9cff), sunCol.clone().multiplyScalar(1 / Math.max(day, 0.001)), day, this.back.color);
    // most of the window light reaches the plant as translucency and rim (see the plant shader); only a little as plain diffuse,
    // because this light casts no shadows and would flatten the crown
    const backFull = 0.3 + 3.1 * day;
    this.back.intensity = 0.1 + 0.4 * day;
    lerpC(C(0x27365c), lerpC(C(0xc4d9ff), C(0xf2c4b0), warm, T), day, this.hemi.color);
    lerpC(C(0x0d0f16), C(0x5b4a3a), day, this.hemi.groundColor);
    // little fill by day: the shaded side of each leaf and pitcher is meant to fall away
    this.hemi.intensity = 0.15 - 0.075 * day;
    this.scene.environmentIntensity = (0.15 + 0.13 * day) * this.envGain;
    this.renderer.toneMappingExposure = 1.25 - 0.33 * day;
    // grow lamp: on by day
    const lampOn = sstep(0.35, 0.6, day);
    // after dark it stays on low and warm, like a night light, and the candle is lit
    const evening = 1 - sstep(0.25, 0.7, day);
    // by day the lamp only tops up from above; at full strength it fills the shadows the sun makes
    this.lampLight.intensity = 0.75 * lampOn + 4.2 * evening;
    lerpC(C(0xffe2c0), C(0xffb46a), evening, this.lampLight.color);
    this.room.glow.value = evening;
    this.room.lampGlow.emissiveIntensity = 0.02 + 1.3 * lampOn + 0.5 * evening;
    this.room.bulb.color.setRGB(0.12 + 2.6 * lampOn + 1.6 * evening, 0.12 + 2.2 * lampOn + 1.0 * evening, 0.14 + 1.7 * lampOn + 0.45 * evening);
    // sky
    const s = this.room.sky;
    lerpC(C(0x070b18), lerpC(C(0x3f86d8), C(0x5a6fb0), warm, T), day, s.uTop.value);
    lerpC(C(0x111a30), lerpC(C(0xcfe4f6), C(0xffb680), warm, T), day, s.uHorizon.value);
    lerpC(C(0x06090c), lerpC(C(0x4d7c3a), C(0x4a4a2c), warm, T), day, s.uGround.value);
    // the view outside is held a little under the plant by day, so the plant is the brightest thing in the frame
    const outside = 1 - 0.24 * day;
    s.uTop.value.multiplyScalar(outside);
    s.uHorizon.value.multiplyScalar(outside);
    s.uGround.value.multiplyScalar(outside);
    s.uNight.value = 1 - day;
    s.uTime.value = this.time;
    // a little haze in the humid air: far things sit back
    lerpC(C(0x0a0d14), lerpC(C(0xb9c7c2), C(0xd9a98a), warm, T), day, this.fog.color);
    const k = 2.2 / Math.max(0.2, -sun.z);
    if (day > 0.02) {
      s.uSunPos.value.set(sun.x * k, sun.y * k - 0.6);
      s.uSunGlow.value.copy(sunCol).multiplyScalar(0.55);
    } else {
      s.uSunPos.value.set(1.2, 1.4);
      s.uSunGlow.value.setRGB(0.32, 0.36, 0.45);
    }
    // plant shader lights (view space)
    const u = this.plant.mats.uniforms;
    const view = this.rig.camera.matrixWorldInverse;
    u.uBackDir.value.copy(this.back.position).sub(this.back.target.position).normalize().transformDirection(view);
    u.uKeyDir.value.copy(kd).transformDirection(view);
    u.uBackCol.value.copy(this.back.color).multiplyScalar(backFull);
    u.uKeyCol.value.copy(this.key.color).multiplyScalar(this.key.intensity);
    u.uRimCol.value.copy(this.back.color).multiplyScalar(0.2 + 1.15 * day);
    // dapple is laid out across the sun's direction, so it falls on the plant as a cast pattern would
    u.uDapX.value.set(kd.z, 0, -kd.x).normalize();
    u.uDapY.value.crossVectors(kd, u.uDapX.value).normalize();
    u.uDapple.value = 0.5 * day;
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

  frame(dt: number, st: PlantState, viewTime: number, selectedRow: number): void {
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
    this.plant.update(st, viewTime, this.time);
    const u = this.plant.mats.uniforms;
    u.uWindTime.value = this.time;
    u.uWindAmp.value = 0.0038 * this.look.wind;
    u.uSelRow.value = selectedRow;
    u.uPulse.value = this.time * 4;
    this.dryNow += (this.dry - this.dryNow) * Math.min(1, dt * 0.8);
    u.uDry.value = this.dryNow;
    this.applyTimeOfDay();
    // the lamp sways a few millimetres
    this.room.lamp.rotation.z = 0.012 * Math.sin(this.time * 0.9);
    this.room.lamp.rotation.x = 0.008 * Math.sin(this.time * 0.63 + 1);
    const hover: THREE.Vector3[] = [];
    for (const s of this.plant.spots.values()) if (viewTime > s.pitcher.openAt && viewTime < s.pitcher.dieAt) hover.push(new THREE.Vector3(...s.anchors.mouth));
    this.life.update(dt, this.time, hover, this.daylight);
    this.draw();
    this.adapt(real);
  }

  /** Render the scene, through the lens pass when it is on. */
  private draw(): void {
    this.renderer.info.reset();
    this.started = true;
    const lens = this.look.lens !== false && !this.autoLensOff;
    // Adaptive resolution changes only this off-screen buffer, never the canvas: the last pass stretches it to fit.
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
    // focus on the plant, which stands at the origin: everything on it stays sharp, the room behind falls away
    u.uFocus!.value = Math.max(0.05, cam.position.z);
    u.uTanHalf!.value = Math.tan((cam.fov * Math.PI) / 360);
    u.uH!.value = size.y;
    u.uLens!.value = lens ? 1 : 0;
    this.renderer.render(this.postScene, this.postCam);
  }

  /**
   * Adaptive resolution: when the frame rate stays under target the picture is rendered at fewer pixels (never less
   * than 60 % of full on a phone, lower on a large desktop canvas) and stretched; when it has run at full speed for a while it tries one step back up, waiting
   * longer each time a step up did not hold. Nothing else is ever reduced: no motion, no geometry, no effects.
   */
  private adapt(dt: number): void {
    // (a gap of over a second is the tab having been away, not a slow frame)
    if (!this.adaptive || dt <= 0 || dt > 1 || document.hidden) return;
    // judged on two-second averages, never on single frames: one slow frame while zooming must not change anything
    this.winT += dt;
    this.winN++;
    if (this.winT < 2) return;
    const f = this.winN / this.winT;
    this.winT = this.winN = 0;
    // the target is 30 frames a second: below that quality gives way, and it is only raised again with clear headroom
    // (a frame rate far under target counts double and takes a double step, so a slow machine is not left waiting)
    const crawl = f < 18;
    if (f < 28) { this.slowT += crawl ? 2 : 1; this.fastT = 0; } else { this.slowT = 0; if (f > 40) this.fastT += 2; }
    const floor = this.minScale();
    const down = (): void => {
      if (this.wentUp) this.retry = Math.min(120, this.retry * 2);
      this.wentUp = false;
      this.slowT = this.fastT = 0;
    };
    if (this.slowT >= 2 && this.resScale > floor) {
      this.resScale = Math.max(floor, Math.round((this.resScale - (crawl ? 0.2 : 0.1)) * 20) / 20);
      down();
    } else if (this.slowT >= 2 && !this.autoLensOff && this.look.lens !== false) {
      // after resolution: drop the lens pass
      this.autoLensOff = true;
      down();
    } else if (this.slowT >= 2 && this.samples > 0) {
      // last resort: the smoothing of edges
      this.samples = 0;
      this.rt?.dispose();
      this.rt = null;
      down();
    } else if (this.fastT >= this.retry && this.samples === 0) {
      this.samples = 4;
      this.rt?.dispose();
      this.rt = null;
      this.wentUp = true;
      this.slowT = this.fastT = 0;
    } else if (this.fastT >= this.retry && this.autoLensOff) {
      this.autoLensOff = false;
      this.wentUp = true;
      this.slowT = this.fastT = 0;
    } else if (this.fastT >= this.retry && this.resScale < 1) {
      this.resScale = Math.min(1, Math.round((this.resScale + 0.1) * 20) / 20);
      this.wentUp = true;
      this.slowT = this.fastT = 0;
    }
  }
  /** Pixels in the canvas at full resolution. */
  private fullPixels(): number {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    return Math.max(1, s.x * s.y);
  }
  /** The lowest resolution allowed: 60 % on a phone-sized canvas, lower on a large one, never under about 0.9 megapixels. */
  private minScale(): number {
    return Math.min(0.6, Math.max(0.35, Math.round(Math.sqrt(0.9e6 / this.fullPixels()) * 20) / 20));
  }
  private samples = 4;
  /** Name of the graphics processor as the browser reports it, and whether it is a software one. */
  readonly gpu: string;
  readonly softwareGpu: boolean;
  /** size of the picture being rendered, before it is stretched to the canvas */
  renderSize(): [number, number] {
    return this.rt ? [this.rt.width, this.rt.height] : [0, 0];
  }
  /** true while adaptive quality has switched the lens pass off */
  autoLensOff = false;
  private winT = 0;
  private winN = 0;
  private wentUp = false;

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
