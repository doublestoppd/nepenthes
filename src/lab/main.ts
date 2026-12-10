// Organ lab: shows single organs on a neutral stage so each can be judged on its
// own from several angles. Driven by URL parameters so screenshots are repeatable.
//   ?set=families|patterns|lids|growth|single  &view=front|side|back|top|three  &seed=1
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Rng } from '../core/rng';
import { frameIdentity, type Vec3 } from '../core/vec';
import { makePalette, makePitcherLook, makePitcherShape, makePitcherTraits } from '../engine/pitcherGen';
import { encodePitcherLook, PATTERNS } from '../geom/look';
import { MeshBuilder } from '../geom/mesh';
import { buildPitcher, fluidRange, LID_SHAPES, PITCHER_FAMILIES, type PitcherPose } from '../geom/pitcher';
import { meshDataToGeometry } from '../render/meshUtil';
import { createPlantMaterials, LookTable } from '../render/plantMaterial';
import { buildLabOrgans } from './organs';

const q = new URLSearchParams(location.search);
const set = q.get('set') ?? 'families';
const view = q.get('view') ?? 'front';
const seed = Number(q.get('seed') ?? 7);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2b2f36);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x4a4036, 0.7);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff2dd, 2.6);
key.position.set(0.5, 1.0, 0.9);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.002;
scene.add(key);
const back = new THREE.DirectionalLight(0xcfe0ff, 1.4);
back.position.set(-0.6, 0.7, -1);
scene.add(back);

const look = new LookTable();
const mats = createPlantMaterials(look);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.002;
floor.receiveShadow = true;
scene.add(floor);

const builder = new MeshBuilder(1 << 16, 1 << 18);
const sheetBuilder = new MeshBuilder(1 << 14, 1 << 16);
const labels: { text: string; at: Vec3 }[] = [];
let row = 0;
const rng = new Rng(seed);
const pal = makePalette(rng);
const traits = makePitcherTraits(rng);
let extentX = 0.6, extentY = 0.25, centreY = 0.08, centreX = 0, centreZ = 0;

function addPitcher(x: number, z: number, o: Parameters<typeof makePitcherShape>[2], pose: PitcherPose, label: string, yaw = 0, id = row): void {
  const r = new Rng(seed * 977 + id * 131 + 5);
  const shape = makePitcherShape(r, traits, o);
  const lk = makePitcherLook(r, pal, traits, o);
  // ?fluid=0..1&prey=0..1&murk=0..1 set what stands in the pitchers
  const lf = encodePitcherLook(lk, shape, pose.wither), fr = fluidRange(shape);
  lf.set([Number(q.get('fluid') ?? 1), Number(q.get('prey') ?? 0), fr[0], fr[1], Number(q.get('murk') ?? 0)], 32);
  look.setRow(row, lf);
  const f = frameIdentity();
  f.o = [x, 0.012, z];
  f.x = [Math.cos(yaw), 0, -Math.sin(yaw)];
  f.z = [Math.sin(yaw), 0, Math.cos(yaw)];
  buildPitcher(builder, shape, pose, f, { radial: 48, rings: 40 }, row, { weight: 0.3, rigid: 0.6 });
  labels.push({ text: label, at: [x, -0.004, z] });
  row++;
}

const full: PitcherPose = { grow: 1, lidOpen: 1, wither: 0 };
if (set === 'families') {
  PITCHER_FAMILIES.forEach((fam, i) => {
    const upper = fam === 'funnel' || fam === 'trumpet';
    addPitcher((i - 2.5) * 0.2, 0, { upper, upperness: upper ? 1 : 0, height: upper ? 0.15 : fam === 'squat' ? 0.1 : 0.14, tendrilRadius: 0.0018, family: fam, pattern: PATTERNS[(i + 1) % PATTERNS.length] }, full, fam);
  });
  extentX = 0.62;
} else if (set === 'patterns') {
  PATTERNS.forEach((p, i) => {
    addPitcher((i - 4) * 0.15, 0, { upper: false, upperness: 0.3, height: 0.13, tendrilRadius: 0.0018, family: i % 2 ? 'tubular' : 'waisted', pattern: p }, full, p);
  });
  extentX = 0.68;
} else if (set === 'lids') {
  LID_SHAPES.forEach((l, i) => {
    addPitcher((i - 1.5) * 0.2, 0, { upper: false, upperness: 0, height: 0.13, tendrilRadius: 0.0018, family: 'tubular', lid: l, pattern: 'speckled' }, full, l);
  });
  extentX = 0.42;
} else if (set === 'growth') {
  const stages: [number, number, number, string][] = [[0.15, 0, 0, 'bud'], [0.4, 0, 0, 'swelling'], [0.7, 0, 0, 'inflating'], [1, 0, 0, 'full, lid shut'], [1, 0.5, 0, 'opening'], [1, 1, 0, 'open'], [1, 1, 0.5, 'browning'], [1, 1, 1, 'withered']];
  stages.forEach(([g, l, w, name], i) => {
    void i;
    // the same individual at each stage
    addPitcher((i - 3.5) * 0.17, 0, { upper: false, upperness: 0, height: 0.13, tendrilRadius: 0.0018 }, { grow: g, lidOpen: l, wither: w }, name, 0, 0);
  });
  extentX = 0.7;
} else if (set === 'single') {
  const fam = (q.get('family') ?? 'waisted') as (typeof PITCHER_FAMILIES)[number];
  const pat = (q.get('pattern') ?? 'speckled') as (typeof PATTERNS)[number];
  const upper = q.get('upper') === '1';
  addPitcher(0, 0, { upper, upperness: upper ? 1 : 0, height: 0.14, tendrilRadius: 0.0018, family: fam, pattern: pat }, full, `${fam} / ${pat}`, Number(q.get('yaw') ?? 0));
  extentX = 0.11;
  extentY = 0.2;
  centreY = 0.085;
} else {
  const ext = buildLabOrgans(set, seed, builder, sheetBuilder, look, labels, q);
  extentX = ext.x;
  extentY = ext.y;
  centreY = ext.cy;
  centreX = ext.cx ?? 0;
  centreZ = ext.cz ?? 0;
  for (const e of ext.extras ?? []) scene.add(e);
  if (ext.floorY !== undefined) floor.position.y = ext.floorY;
}

const solid = new THREE.Mesh(meshDataToGeometry(builder.finish()), mats.solid);
solid.castShadow = solid.receiveShadow = true;
solid.customDepthMaterial = mats.depth;
solid.frustumCulled = false;
scene.add(solid);
if (sheetBuilder.nv > 0) {
  const sheet = new THREE.Mesh(meshDataToGeometry(sheetBuilder.finish()), mats.sheet);
  sheet.castShadow = sheet.receiveShadow = true;
  sheet.customDepthMaterial = mats.depth;
  sheet.frustumCulled = false;
  scene.add(sheet);
}

// camera
const cam = new THREE.PerspectiveCamera(24, innerWidth / innerHeight, 0.02, 50);
const target = new THREE.Vector3(centreX, centreY, centreZ);
const halfH = Math.max(extentY * 0.5, (extentX / cam.aspect));
const distance = (halfH * 1.12) / Math.tan((cam.fov * Math.PI) / 360);
const dirs: Record<string, [number, number, number]> = {
  front: [0, 0.12, 1],
  side: [1, 0.12, 0.0001],
  back: [0, 0.12, -1],
  top: [0, 1, 0.35],
  three: [0.7, 0.45, 1],
  under: [0.3, -0.35, 1],
};
const d = new THREE.Vector3(...(dirs[view] ?? dirs.front!)).normalize();
cam.position.copy(target).addScaledVector(d, distance * (Number(q.get('zoom') ?? 1)));
cam.lookAt(target);
key.shadow.camera.left = -extentX - 0.2;
key.shadow.camera.right = extentX + 0.2;
key.shadow.camera.top = 1.6;
key.shadow.camera.bottom = -1.2;
key.target.position.copy(target);
scene.add(key.target);
key.shadow.camera.near = 0.1;
key.shadow.camera.far = 6;
key.position.copy(target).add(new THREE.Vector3(0.5, 1.0, 0.9).normalize().multiplyScalar(2.5));

const labelRoot = document.getElementById('labels')!;
const labelEls = labels.map((l) => {
  const el = document.createElement('div');
  el.textContent = l.text;
  labelRoot.appendChild(el);
  return el;
});

const clock = new THREE.Clock();
const tmp = new THREE.Vector3();
function frame(): void {
  const t = clock.getElapsedTime();
  mats.uniforms.uWindTime.value = t;
  mats.uniforms.uPlantTime.value = Number(q.get('t') ?? q.get('day') ?? 200);
  mats.uniforms.uBackDir.value.copy(back.position).normalize().transformDirection(cam.matrixWorldInverse);
  mats.uniforms.uKeyDir.value.copy(key.position).sub(key.target.position).normalize().transformDirection(cam.matrixWorldInverse);
  mats.uniforms.uBackCol.value.copy(back.color).multiplyScalar(back.intensity);
  mats.uniforms.uKeyCol.value.copy(key.color).multiplyScalar(key.intensity);
  renderer.render(scene, cam);
  labels.forEach((l, i) => {
    tmp.set(l.at[0], l.at[1], l.at[2]).project(cam);
    labelEls[i]!.style.left = `${(tmp.x * 0.5 + 0.5) * innerWidth}px`;
    labelEls[i]!.style.top = `${(-tmp.y * 0.5 + 0.5) * innerHeight + 4}px`;
  });
  (window as unknown as { __ready: boolean }).__ready = true;
  requestAnimationFrame(frame);
}
cam.updateMatrixWorld();
frame();
