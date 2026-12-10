// The three.js stage: renderer, room, lights, plant view, camera, ambient life.
//
// Budget (decided up front, for 60 fps on a recent phone with a mature plant):
//   draw calls  <= 40 colour + <= 12 shadow    (plant = 4, room ~ 18, life = 3)
//   triangles   <= 300k plant (x2 with the shadow pass), ~25k room
//   shadows     one 2048 x 2048 map, one directional light
//   pixels      device pixel ratio capped at 2, no post-processing passes
import * as THREE from 'three';
import type { PlantState } from '../engine/types';
import { WORLD } from '../engine/world';
import { AmbientLife } from './life';
import { CameraRig } from './cameraRig';
import { PlantView } from './plantView';
import { type Room, buildRoom } from './room';

export interface LookSettings {
  /** key light azimuth (deg, 0 = from the viewer, negative = from the left) and elevation (deg) */
  lightAz: number;
  lightEl: number;
  /** 0..2 */
  wind: number;
  /** hour 0..24, or null to follow the clock */
  hour: number | null;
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
  daylight = 1;
  hour = 12;
  look: LookSettings = { ...DEFAULT_LOOK };
  fps = 60;
  private fpsAcc = 0;
  private fpsN = 0;
  private tmp = new THREE.Color();
  private ray = new THREE.Raycaster();

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = C(0x0c0d10);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(buildEnvScene(), 0.03).texture;
    pmrem.dispose();

    this.room = buildRoom();
    this.scene.add(this.room.group, this.plant.group, this.life.group);
    this.scene.add(this.hemi, this.key, this.key.target, this.back, this.back.target);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    const sc = this.key.shadow.camera;
    sc.left = -1.45;
    sc.right = 1.45;
    sc.top = 1.6;
    sc.bottom = -1.5;
    sc.near = 0.5;
    sc.far = 9;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.004;
    this.key.shadow.radius = 2.2;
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
    this.renderer.setSize(w, h, false);
    this.rig.resize(w, h);
  }

  /** Fit the pan/zoom limits to the plant's current height. */
  setPlantBounds(st: PlantState, t: number): void {
    let top = 0.35;
    for (const a of st.axes) for (const n of a.nodes) if (n.bornAt <= t && n.pos[1] > top) top = n.pos[1];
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
    this.key.intensity = 0.4 + 4.4 * day;
    // window light from behind: rim and translucency
    this.back.position.copy(this.back.target.position).addScaledVector(sun.clone().setY(Math.max(0.25, sun.y)), 4);
    lerpC(C(0x7f9cff), sunCol.clone().multiplyScalar(1 / Math.max(day, 0.001)), day, this.back.color);
    // most of the window light reaches the plant as translucency and rim (see the plant shader); only a little as plain diffuse,
    // because this light casts no shadows and would flatten the crown
    const backFull = 0.3 + 2.5 * day;
    this.back.intensity = 0.1 + 0.4 * day;
    lerpC(C(0x27365c), lerpC(C(0xc4d9ff), C(0xf2c4b0), warm, T), day, this.hemi.color);
    lerpC(C(0x0d0f16), C(0x5b4a3a), day, this.hemi.groundColor);
    this.hemi.intensity = 0.15 - 0.03 * day;
    this.scene.environmentIntensity = 0.15 + 0.13 * day;
    this.renderer.toneMappingExposure = 1.25 - 0.33 * day;
    // grow lamp: on by day
    const lampOn = sstep(0.35, 0.6, day);
    this.lampLight.intensity = 1.5 * lampOn;
    this.room.lampGlow.emissiveIntensity = 0.02 + 1.3 * lampOn;
    this.room.bulb.color.setRGB(0.12 + 2.6 * lampOn, 0.12 + 2.2 * lampOn, 0.14 + 1.7 * lampOn);
    // sky
    const s = this.room.sky;
    lerpC(C(0x070b18), lerpC(C(0x3f86d8), C(0x5a6fb0), warm, T), day, s.uTop.value);
    lerpC(C(0x111a30), lerpC(C(0xcfe4f6), C(0xffb680), warm, T), day, s.uHorizon.value);
    lerpC(C(0x06090c), lerpC(C(0x4d7c3a), C(0x4a4a2c), warm, T), day, s.uGround.value);
    s.uNight.value = 1 - day;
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
    u.uRimCol.value.copy(this.back.color).multiplyScalar(0.12 + 0.6 * day);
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
    this.fpsAcc += dt;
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
    this.applyTimeOfDay();
    // the lamp sways a few millimetres
    this.room.lamp.rotation.z = 0.012 * Math.sin(this.time * 0.9);
    this.room.lamp.rotation.x = 0.008 * Math.sin(this.time * 0.63 + 1);
    const hover: THREE.Vector3[] = [];
    for (const s of this.plant.spots.values()) if (viewTime > s.pitcher.openAt && viewTime < s.pitcher.dieAt) hover.push(new THREE.Vector3(...s.anchors.mouth));
    this.life.update(dt, this.time, hover, this.daylight);
    this.renderer.render(this.scene, this.rig.camera);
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
    this.renderer.render(this.scene, this.rig.camera);
    return this.canvas.toDataURL('image/png');
  }
}
