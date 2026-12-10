// Sparse ambient life: two flies near the pitchers and a few dust motes in the light.
import * as THREE from 'three';

interface Fly {
  mesh: THREE.Mesh;
  centre: THREE.Vector3;
  goal: THREE.Vector3;
  phase: number;
  retarget: number;
  dive: { from: THREE.Vector3; mouth: THREE.Vector3; throat: THREE.Vector3; t: number; done: () => void } | null;
  hidden: number;
}

export class AmbientLife {
  readonly group = new THREE.Group();
  /**
   * The dust motes, kept apart from the rest: they are drawn over the finished picture, after the lens pass. Inside it
   * a mote was blurred or not according to what happened to lie behind it, so it kept changing as it drifted.
   */
  readonly overlay = new THREE.Group();
  private flies: Fly[] = [];
  private dust: THREE.Points;
  private dustBase: Float32Array;
  private dustMat: THREE.PointsMaterial;

  constructor() {
    const body = new THREE.SphereGeometry(0.0022, 6, 5);
    body.scale(1, 0.8, 1.6);
    const wingMat = new THREE.MeshBasicMaterial({ color: 0x15130f });
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(body, wingMat);
      this.group.add(mesh);
      this.flies.push({ mesh, centre: new THREE.Vector3(0.1 - i * 0.2, 0.25, 0.1), goal: new THREE.Vector3(0.1 - i * 0.2, 0.25, 0.1), phase: i * 3.1, retarget: 2 + i * 3, dive: null, hidden: 0 });
    }
    const n = 34;
    this.dustBase = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      this.dustBase[i * 3] = (Math.random() - 0.5) * 1.6;
      this.dustBase[i * 3 + 1] = -0.6 + Math.random() * 2.0;
      this.dustBase[i * 3 + 2] = -0.35 + Math.random() * 0.9;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.dustBase.slice(), 3));
    // Each mote is a soft round glow, bright in the middle and fading to nothing at its edge. (A plain point is a hard
    // square: sharp wherever the lens pass left it alone, smeared wherever it blurred what lay behind it.)
    const N = 32, px = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.hypot((x + 0.5) / N - 0.5, (y + 0.5) / N - 0.5) * 2;
      const v = Math.max(0, 1 - d);
      px.set([255, 255, 255, Math.round(255 * v * v * (3 - 2 * v))], (y * N + x) * 4);
    }
    const soft = new THREE.DataTexture(px, N, N, THREE.RGBAFormat);
    soft.magFilter = soft.minFilter = THREE.LinearFilter;
    soft.needsUpdate = true;
    this.dustMat = new THREE.PointsMaterial({ color: 0xfff3d8, map: soft, size: 0.011, sizeAttenuation: true, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
    this.dust = new THREE.Points(g, this.dustMat);
    this.dust.frustumCulled = false;
    this.overlay.add(this.dust);
  }

  /** Send a fly into a pitcher; `done` runs when it drops in. */
  dive(mouth: THREE.Vector3, throat: THREE.Vector3, done: () => void): void {
    const f = this.flies[0]!;
    f.hidden = 0;
    f.mesh.visible = true;
    f.dive = { from: f.mesh.position.clone(), mouth: mouth.clone().add(new THREE.Vector3(0, 0.03, 0.01)), throat, t: 0, done };
  }

  update(dt: number, time: number, hoverPoints: THREE.Vector3[], daylight: number): void {
    for (const f of this.flies) {
      if (f.dive) {
        f.dive.t += dt / 1.1;
        const t = f.dive.t;
        if (t < 0.7) f.mesh.position.lerpVectors(f.dive.from, f.dive.mouth, 1 - Math.pow(1 - t / 0.7, 2));
        else f.mesh.position.lerpVectors(f.dive.mouth, f.dive.throat, Math.min(1, (t - 0.7) / 0.3));
        f.mesh.position.x += Math.sin(time * 31) * 0.004 * (1 - t);
        if (t >= 1) {
          f.dive.done();
          f.dive = null;
          f.hidden = 3.5;
          f.mesh.visible = false;
        }
        continue;
      }
      if (f.hidden > 0) {
        f.hidden -= dt;
        if (f.hidden <= 0) {
          f.mesh.visible = true;
          f.centre.set(0.5, 0.6, 0.3);
        }
        continue;
      }
      f.retarget -= dt;
      if (f.retarget <= 0) {
        f.retarget = 5 + Math.random() * 8;
        if (hoverPoints.length) f.goal.copy(hoverPoints[Math.floor(Math.random() * hoverPoints.length)]!).add(new THREE.Vector3(0, 0.05, 0.03));
        else f.goal.set((Math.random() - 0.5) * 0.4, 0.15 + Math.random() * 0.3, 0.1);
      }
      f.centre.lerp(f.goal, 1 - Math.exp(-dt * 0.9));
      const a = time * 2.3 + f.phase;
      const r = 0.035 + 0.02 * Math.sin(time * 0.7 + f.phase);
      f.mesh.position.set(f.centre.x + Math.sin(a * 1.3) * r + Math.sin(a * 5.1) * 0.006, f.centre.y + Math.sin(a * 1.9 + 1) * r * 0.6 + Math.sin(a * 6.3) * 0.004, f.centre.z + Math.cos(a * 1.1) * r);
      f.mesh.rotation.y = a * 1.3;
    }
    const pos = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < arr.length / 3; i++) {
      const bx = this.dustBase[i * 3]!, by = this.dustBase[i * 3 + 1]!, bz = this.dustBase[i * 3 + 2]!;
      const ph = i * 1.7;
      arr[i * 3] = bx + Math.sin(time * 0.11 + ph) * 0.12;
      arr[i * 3 + 1] = -0.6 + ((by + 0.6 + time * 0.006 * (1 + (i % 3))) % 2.0);
      arr[i * 3 + 2] = bz + Math.cos(time * 0.09 + ph * 1.3) * 0.08;
    }
    pos.needsUpdate = true;
    this.dustMat.opacity = 0.12 + 0.42 * daylight;
  }
}
