// Orbit camera: it circles the plant freely. One finger (or the mouse) turns it, pinch or wheel zooms, two fingers
// (or the right mouse button, or shift) slide the view. Limits keep the plant in sight and the camera above the ground.
import * as THREE from 'three';

export interface ViewBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface View {
  /** point looked at */
  x: number;
  y: number;
  z: number;
  /** distance from it */
  d: number;
  /** angle round the plant, 0 = from the front; and above the horizontal */
  yaw: number;
  pitch: number;
}

const PITCH_MIN = -0.5, PITCH_MAX = 1.2;
/** the whole-plant view looks very slightly down */
export const HOME_PITCH = 0.06;

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.05, 80);
  private cur: View = { x: 0, y: 0.1, z: 0, d: 4, yaw: 0, pitch: HOME_PITCH };
  private goal: View = { ...this.cur };
  /** The widest the view may get: this box (taken as wide in depth as it is across) always fits at full zoom-out. */
  bounds: ViewBounds = { minX: -0.6, maxX: 0.6, minY: -1.05, maxY: 1.4 };
  /** The box the whole-plant view fits: the plant and its pot. Without one, the whole of bounds is shown. */
  home: ViewBounds | null = null;
  readonly minDist = 0.3;
  /** Where the point looked at may be (as far in depth as across). */
  focusBox: ViewBounds = { minX: -0.34, maxX: 0.34, minY: -0.8, maxY: 1.2 };
  /** the camera never goes below this height */
  floorY = -1;
  /** height of the ground at a point; the camera is kept above it */
  groundAt: ((x: number, z: number) => number) | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private moved = 0;
  private panning = false;
  onTap: ((x: number, y: number) => void) | null = null;
  onUserMove: (() => void) | null = null;

  constructor(private el: HTMLElement) {
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.up);
    el.addEventListener('lostpointercapture', this.up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => { this.pointers.clear(); this.pinch = 0; });
    el.addEventListener('wheel', this.wheel, { passive: false });
  }

  /** Distance from the camera to the point it looks at. */
  get distance(): number {
    return this.cur.d;
  }
  private tanHalf(): number {
    return Math.tan((this.camera.fov * Math.PI) / 360);
  }
  /** Distance at which the whole bounds (plus a small margin) fits. */
  maxDist(): number {
    const b = this.bounds, m = 1.07;
    const h = (b.maxY - b.minY) * m, w = (b.maxX - b.minX) * m;
    return Math.max(h / (2 * this.tanHalf()), w / (2 * this.tanHalf() * this.camera.aspect));
  }
  private clampGoal(): void {
    const g = this.goal, f = this.focusBox, b = this.bounds;
    g.d = Math.min(this.maxDist(), Math.max(this.minDist, g.d));
    g.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, g.pitch));
    // the point looked at stays on the plant
    g.x = Math.min(f.maxX, Math.max(f.minX, g.x));
    g.z = Math.min(f.maxX, Math.max(f.minX, g.z));
    g.y = Math.min(Math.max(f.maxY, b.minY), Math.max(f.minY, g.y));
    // and the camera stays above the ground: looking up from low down is fine, from under the floor is not
    const low = (this.floorY + 0.06 - g.y) / g.d;
    if (low > -1 && Math.sin(g.pitch) < low) g.pitch = Math.asin(Math.min(1, low));
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 36 : 30;
    this.camera.updateProjectionMatrix();
    this.clampGoal();
  }
  /** Centre and distance of the whole-plant view: the plant box fitted between the title and the buttons. */
  private homeView(): { x: number; y: number; d: number } {
    const b = this.bounds, h = this.home;
    if (!h) return { x: 0, y: (b.minY + b.maxY) / 2, d: this.maxDist() };
    const top = 0.08, bottom = this.camera.aspect < 0.8 ? 0.17 : 0.11, m = 1.06;
    const viewH = Math.max(((h.maxY - h.minY) * m) / (1 - top - bottom), ((h.maxX - h.minX) * m) / this.camera.aspect);
    const d = Math.min(this.maxDist(), viewH / (2 * this.tanHalf()));
    const shown = 2 * d * this.tanHalf();
    return { x: 0, y: (h.minY + h.maxY) / 2 - ((bottom - top) / 2) * shown, d };
  }
  /**
   * Whole-plant view. The angle the user has turned to is kept (the plant is framed from wherever they are looking)
   * unless `front` asks for the view from the front.
   */
  /** the angle the whole-plant view looks down at (steeper for a plant that lies on the ground) */
  homePitch = HOME_PITCH;
  frameAll(immediate = false, front = false): void {
    const h = this.homeView();
    this.goal.x = h.x;
    this.goal.y = h.y;
    this.goal.z = 0;
    this.goal.d = h.d;
    if (front || immediate) {
      // turn back the short way round
      this.cur.yaw = Math.atan2(Math.sin(this.cur.yaw), Math.cos(this.cur.yaw));
      this.goal.yaw = 0;
      this.goal.pitch = this.homePitch;
    }
    this.clampGoal();
    if (immediate) this.cur = { ...this.goal };
  }
  /** Close view of a point (a pitcher), from the side of the plant it is on. */
  focus(p: THREE.Vector3, size: number): void {
    const d = Math.max(this.minDist, (size * 1.25) / this.tanHalf() / Math.min(1, this.camera.aspect));
    const g = this.goal;
    g.x = p.x;
    g.y = p.y;
    g.z = p.z;
    g.d = d;
    if (Math.hypot(p.x, p.z) > 0.03) {
      const want = Math.atan2(p.x, p.z);
      g.yaw = this.cur.yaw + Math.atan2(Math.sin(want - this.cur.yaw), Math.cos(want - this.cur.yaw));
    }
    g.pitch = 0.12;
    this.clampGoal();
  }
  /** Set the view directly: point looked at (on the centre plane), distance as a fraction of the widest, angles in degrees. */
  setView(x: number, y: number, frac: number, yawDeg = 0, pitchDeg = (HOME_PITCH * 180) / Math.PI): void {
    this.goal = { x, y, z: 0, d: this.maxDist() * frac, yaw: (yawDeg * Math.PI) / 180, pitch: (pitchDeg * Math.PI) / 180 };
    this.clampGoal();
    this.cur = { ...this.goal };
  }
  isWide(): boolean {
    return this.goal.d > this.homeView().d * 0.97;
  }
  zoomFraction(): number {
    return (this.cur.d - this.minDist) / (this.maxDist() - this.minDist);
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 9);
    const ok = (v: View): boolean => v.d > 0 && Number.isFinite(v.x + v.y + v.z + v.yaw + v.pitch);
    if (!ok(this.goal)) {
      this.goal = { x: 0, y: 0.1, z: 0, d: 4, yaw: 0, pitch: this.homePitch };
      this.frameAll();
    }
    if (!ok(this.cur)) this.cur = { ...this.goal };
    const c = this.cur, g = this.goal;
    c.x += (g.x - c.x) * k;
    c.y += (g.y - c.y) * k;
    c.z += (g.z - c.z) * k;
    c.yaw += (g.yaw - c.yaw) * k;
    c.pitch += (g.pitch - c.pitch) * k;
    c.d *= Math.exp(Math.log(g.d / c.d) * k);
    const cp = Math.cos(c.pitch);
    this.camera.position.set(c.x + c.d * Math.sin(c.yaw) * cp, c.y + c.d * Math.sin(c.pitch), c.z + c.d * Math.cos(c.yaw) * cp);
    if (this.groundAt) {
      // close to the plant the camera may come down to the moss; further out it stays above the ferns
      const p = this.camera.position, rho = Math.hypot(p.x, p.z), t = Math.min(1, Math.max(0, (rho - 0.5) / 1.2));
      p.y = Math.max(p.y, this.groundAt(p.x, p.z) + 0.08 + 0.5 * t * t * (3 - 2 * t));
    }
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(c.x, c.y, c.z);
    this.camera.near = Math.max(0.03, c.d * 0.12);
    this.camera.far = c.d + 60;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  private worldPerPixel(): number {
    return (2 * this.goal.d * this.tanHalf()) / this.el.clientHeight;
  }
  private zoomBy(factor: number): void {
    this.goal.d = Math.min(this.maxDist(), Math.max(this.minDist, this.goal.d * factor));
    this.clampGoal();
    this.onUserMove?.();
  }
  private turn(dx: number, dy: number): void {
    // a drag across the screen is about a full turn
    const s = (Math.PI * 1.6) / Math.max(320, this.el.clientWidth);
    this.goal.yaw -= dx * s;
    this.goal.pitch += dy * s;
    this.clampGoal();
    this.onUserMove?.();
  }
  /** Slide the point looked at across the screen plane. */
  private slide(dx: number, dy: number): void {
    const w = this.worldPerPixel(), g = this.goal;
    const cy = Math.cos(g.yaw), sy = Math.sin(g.yaw), sp = Math.sin(g.pitch), cp = Math.cos(g.pitch);
    // screen right and screen up, in the world
    g.x -= dx * w * cy - dy * w * -sp * sy;
    g.z -= dx * w * -sy - dy * w * -sp * cy;
    g.y += dy * w * cp;
    this.clampGoal();
    this.onUserMove?.();
  }
  private wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    this.zoomBy(Math.exp(Math.max(-120, Math.min(120, dy)) * 0.0016));
  };
  private down = (e: PointerEvent): void => {
    // A finger whose release was never reported (it ended over a button, or the browser took the gesture) must not be
    // left behind: with a ghost in the list every later touch would be read as a pinch against it.
    if (e.isPrimary) { this.pointers.clear(); this.pinch = 0; }
    try { this.el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) {
      this.moved = 0;
      this.panning = e.button === 2 || e.button === 1 || e.shiftKey;
    }
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      this.moved = 99;
    }
  };
  private move = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size === 1) {
      this.moved += Math.abs(dx) + Math.abs(dy);
      if (this.moved > 6) {
        if (this.panning) this.slide(dx, dy);
        else this.turn(dx, dy);
      }
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (this.pinch > 8 && d > 8) this.zoomBy(Math.min(1.5, Math.max(0.67, this.pinch / d)));
      this.pinch = d;
      // two fingers moving together slide the view (each finger's move counts for half)
      this.slide(dx / 2, dy / 2);
    }
  };
  private up = (e: PointerEvent): void => {
    const had = this.pointers.delete(e.pointerId);
    if (had && this.pointers.size === 0 && this.moved <= 6 && e.type === 'pointerup' && e.button === 0) this.onTap?.(e.clientX, e.clientY);
    if (this.pointers.size < 2) this.pinch = 0;
  };
}
