// The set: a pedestal in an open space, the terracotta pot on it with a trellis standing in the soil, and a pendant
// lamp hanging above. Static geometry.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRELLIS_FOOT_DEPTH, WORLD, archY, potRadiusAt, trellisBars } from '../engine/world';

const W = WORLD;
const NOISE = 'float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nfloat tn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y); }\nfloat gH; float gR;\nvec3 bumpN(vec3 N, vec3 vp, float h) { vec3 dpx = dFdx(vp), dpy = dFdy(vp); float dhx = dFdx(h), dhy = dFdy(h); vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1); return normalize(abs(det) * N - sign(det) * (dhx * r1 + dhy * r2)); }';

function bar(a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 8): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), sides, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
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


export interface BackdropUniforms {
  uTop: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  uGround: { value: THREE.Color };
}

export interface Room {
  group: THREE.Group;
  lamp: THREE.Group;
  lampGlow: THREE.MeshStandardMaterial;
  bulb: THREE.MeshBasicMaterial;
  /** colours of the open space round the set: overhead, at eye level, and the ground it stands on */
  sky: BackdropUniforms;
  /** the ground's colour is kept in step with the backdrop's by the stage */
  groundMat: THREE.MeshStandardMaterial;
  /** world position of the lamp's light source at rest */
  lampPos: THREE.Vector3;
}

/** The pedestal: a turned stone column with a plinth and a round top the saucer stands on. */
function buildPedestal(): THREE.BufferGeometry {
  const top = W.shelfY, f = W.floorY, R = W.pedestalR;
  const pts: THREE.Vector2[] = [];
  const P = (r: number, y: number) => pts.push(new THREE.Vector2(r, y));
  P(0.001, f);
  P(R + 0.03, f);
  P(R + 0.03, f + 0.05);
  P(R + 0.018, f + 0.062);
  P(R - 0.03, f + 0.075);
  P(R - 0.055, f + 0.11);
  P(R - 0.07, f + 0.16);
  P(R - 0.085, top - 0.2);
  P(R - 0.08, top - 0.12);
  P(R - 0.05, top - 0.07);
  P(R - 0.012, top - 0.045);
  P(R, top - 0.036);
  P(R, top - 0.004);
  P(R - 0.004, top);
  P(0.001, top);
  return new THREE.LatheGeometry(pts, 72);
}

export function buildRoom(): Room {
  const group = new THREE.Group();

  // The open space: a soft dome of colour with no features, and a ground that fades into it at the edges, so there is
  // a floor for shadows to fall on but no horizon line.
  const sky: BackdropUniforms = { uTop: { value: new THREE.Color(0x8fa3b5) }, uHorizon: { value: new THREE.Color(0xd9dcd8) }, uGround: { value: new THREE.Color(0x8d8a84) } };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(30, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: sky as unknown as Record<string, THREE.IUniform>,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGround; varying vec3 vDir;
void main() {
  float y = normalize(vDir).y;
  vec3 c = y > 0.0 ? mix(uHorizon, uTop, pow(smoothstep(0.0, 0.9, y), 0.7)) : mix(uHorizon, uGround, smoothstep(0.0, -0.25, y));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }),
  );
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  group.add(dome);
  const N = 128, fade = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = Math.hypot((x + 0.5) / N - 0.5, (y + 0.5) / N - 0.5) * 2;
    const v = 1 - Math.min(1, Math.max(0, (d - 0.3) / 0.65));
    fade.set([255, 255, 255, Math.round(255 * v * v * (3 - 2 * v))], (y * N + x) * 4);
  }
  const fadeTex = new THREE.DataTexture(fade, N, N, THREE.RGBAFormat);
  fadeTex.magFilter = fadeTex.minFilter = THREE.LinearFilter;
  fadeTex.needsUpdate = true;
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.95, metalness: 0, map: fadeTex, transparent: true, fog: false });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(9, 64), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = W.floorY;
  ground.receiveShadow = true;
  ground.renderOrder = -5;
  group.add(ground);

  // pale stone, a little uneven
  const stone = new THREE.MeshStandardMaterial({ color: 0xd3cdc0, roughness: 0.82 });
  stone.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOPos;\n' + NOISE)
      .replace('#include <color_fragment>', '#include <color_fragment>\n{ float ang = atan(vOPos.z, vOPos.x); vec2 q = vec2(ang * 0.2, vOPos.y); float big = tn(q * 7.0) * 0.6 + tn(q * 19.0 + 3.0) * 0.4; float grit = tn(q * 240.0) * 0.5 + tn(q * 610.0 + 5.0) * 0.5; diffuseColor.rgb *= 0.86 + 0.2 * big; diffuseColor.rgb *= 0.94 + 0.12 * grit; gH = 0.00012 * grit * (1.0 - smoothstep(0.15, 0.5, fwidth(q.y * 240.0))); }')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpN(normal, -vViewPosition, gH);');
  };
  const pedestal = new THREE.Mesh(buildPedestal(), stone);
  pedestal.castShadow = pedestal.receiveShadow = true;
  group.add(pedestal);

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
  // the trellis: exactly the bars the plant climbs, their feet in the soil, with a ball on the crown of the arch
  const tg: THREE.BufferGeometry[] = [];
  for (const b of trellisBars()) {
    tg.push(bar(new THREE.Vector3(...b.a), new THREE.Vector3(...b.b), b.r, 10));
    // a small ball at each end rounds the joints between the straight pieces
    const ball = new THREE.SphereGeometry(b.r, 10, 6);
    ball.translate(b.b[0], b.b[1], b.b[2]);
    tg.push(ball);
  }
  const finial = new THREE.SphereGeometry(0.013, 14, 10);
  finial.translate(0, archY(0) + 0.016, W.trellisZ);
  tg.push(finial);
  void TRELLIS_FOOT_DEPTH;
  const trellis = new THREE.Mesh(mergeGeometries(tg.map((g) => (g.index ? g.toNonIndexed() : g)), false), iron);
  trellis.castShadow = trellis.receiveShadow = true;
  group.add(trellis);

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

  // pendant lamp: hangs on a long cord from far overhead, above and a little in front of the plant
  const lamp = new THREE.Group();
  const lampX = 0.0, lampZ = 0.22, shadeY = 1.44;
  // (the cord runs up out of sight)
  const hangY = 9;
  lamp.position.set(lampX, hangY, lampZ);
  const drop = hangY - shadeY;
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.45, metalness: 0.7 });
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, drop - 0.1, 6), dark);
  cord.position.y = -(drop - 0.1) / 2;
  const sp: THREE.Vector2[] = [new THREE.Vector2(0.02, 0), new THREE.Vector2(0.03, -0.02), new THREE.Vector2(0.06, -0.05), new THREE.Vector2(0.135, -0.1), new THREE.Vector2(0.165, -0.13), new THREE.Vector2(0.17, -0.138)];
  const lampGlow = new THREE.MeshStandardMaterial({ color: 0xd9c8a8, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide, emissive: 0xffd9a0, emissiveIntensity: 0.4 });
  const shade = new THREE.Mesh(new THREE.LatheGeometry(sp, 40), lampGlow);
  shade.position.y = -(drop - 0.1);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.05, 12), dark);
  cap.position.y = -(drop - 0.1) + 0.02;
  const bulb = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
  const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 12), bulb);
  bulbMesh.position.y = -(drop - 0.1) - 0.085;
  lamp.add(cord, shade, cap, bulbMesh);
  // the lamp has materials of its own so that it can fade out when the camera rises above it (see Stage)
  lamp.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.material !== lampGlow && m.material !== bulb) m.material = (m.material as THREE.Material).clone();
    (m.material as THREE.Material).transparent = true;
  });
  group.add(lamp);


  return { group, lamp, lampGlow, bulb, sky, groundMat, lampPos: new THREE.Vector3(lampX, shadeY - 0.1, lampZ) };
}
