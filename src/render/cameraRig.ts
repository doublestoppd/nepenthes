// Front-facing camera: pan (drag) and zoom (wheel / pinch) only, with limits.
import * as THREE from 'three';

export interface ViewBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.05, 40);
  /** current and goal: centre of view and distance from the focus plane */
  private cur = { x: 0, y: 0.1, d: 4, z: 0 };
  private goal = { x: 0, y: 0.1, d: 4, z: 0 };
  bounds: ViewBounds = { minX: -0.6, maxX: 0.6, minY: -1.05, maxY: 1.4 };
  /** The box the whole-plant view fits: the plant and its pot. Without one, the whole of bounds is shown. */
  home: ViewBounds | null = null;
  readonly minDist = 0.3;
  /** Where the centre of the view may be. */
  focusBox: ViewBounds = { minX: -0.34, maxX: 0.34, minY: -0.8, maxY: 1.2 };
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private moved = 0;
  onTap: ((x: number, y: number) => void) | null = null;
  onUserMove: (() => void) | null = null;

  constructor(private el: HTMLElement) {
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.up);
    el.addEventListener('lostpointercapture', this.up);
    window.addEventListener('blur', () => { this.pointers.clear(); this.pinch = 0; });
    el.addEventListener('wheel', this.wheel, { passive: false });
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
    const g = this.goal, b = this.bounds;
    const dmax = this.maxDist();
    g.d = Math.min(dmax, Math.max(this.minDist, g.d));
    const halfH = g.d * this.tanHalf(), halfW = halfH * this.camera.aspect;
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    const m = 1.07;
    // the view rectangle must stay inside the (slightly enlarged) bounds
    const rx = Math.max(0, ((b.maxX - b.minX) * m) / 2 - halfW + 0.04), ry = Math.max(0, ((b.maxY - b.minY) * m) / 2 - halfH + 0.04);
    g.x = Math.min(cx + rx, Math.max(cx - rx, g.x));
    g.y = Math.min(cy + ry, Math.max(cy - ry, g.y));
    // and its centre must stay on the plant and stand, so a close view cannot wander onto bare wall or floor
    const f = this.focusBox;
    g.x = Math.min(f.maxX, Math.max(f.minX, g.x));
    g.y = Math.min(Math.max(f.maxY, cy - ry), Math.max(Math.min(f.minY, cy + ry), g.y));
    // ease the focus depth back to the plant's centre plane as the view widens
    const k = Math.min(1, Math.max(0, (g.d - 0.6) / 1.2));
    g.z = g.z * (1 - k);
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 36 : 30;
    this.camera.updateProjectionMatrix();
    this.clampGoal();
  }
  /** Distance and centre height of the whole-plant view: the plant box fitted between the title and the buttons. */
  private homeView(): { x: number; y: number; d: number } {
    const b = this.bounds, h = this.home;
    if (!h) return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, d: this.maxDist() };
    const top = 0.08, bottom = this.camera.aspect < 0.8 ? 0.17 : 0.11, m = 1.06;
    const viewH = Math.max(((h.maxY - h.minY) * m) / (1 - top - bottom), ((h.maxX - h.minX) * m) / this.camera.aspect);
    const d = Math.min(this.maxDist(), viewH / (2 * this.tanHalf()));
    const shown = 2 * d * this.tanHalf();
    return { x: (h.minX + h.maxX) / 2, y: (h.minY + h.maxY) / 2 - ((bottom - top) / 2) * shown, d };
  }
  /** Whole-plant view. */
  frameAll(immediate = false): void {
    this.goal = { ...this.homeView(), z: 0 };
    this.clampGoal();
    if (immediate) this.cur = { ...this.goal };
  }
  /** Close view of a point (a pitcher). */
  focus(p: THREE.Vector3, size: number): void {
    const d = Math.max(this.minDist, (size * 1.25) / this.tanHalf() / Math.min(1, this.camera.aspect));
    this.goal = { x: p.x, y: p.y, d, z: p.z };
    this.clampGoal();
    this.goal.z = p.z;
  }
  /** Set the view directly (centre and distance as a fraction of the widest view). */
  setView(x: number, y: number, frac: number): void {
    this.goal = { x, y, d: this.maxDist() * frac, z: 0 };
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
    if (!(this.goal.d > 0) || !Number.isFinite(this.goal.x + this.goal.y + this.goal.z)) this.frameAll();
    if (!(this.cur.d > 0) || !Number.isFinite(this.cur.x + this.cur.y + this.cur.z)) this.cur = { ...this.goal };
    const c = this.cur, g = this.goal;
    c.x += (g.x - c.x) * k;
    c.y += (g.y - c.y) * k;
    c.z += (g.z - c.z) * k;
    c.d *= Math.exp(Math.log(g.d / c.d) * k);
    this.camera.position.set(c.x, c.y, c.z + c.d);
    this.camera.rotation.set(0, 0, 0);
    this.camera.near = Math.max(0.03, c.d * 0.12);
    this.camera.far = c.d + 14;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  private worldPerPixel(): number {
    return (2 * this.goal.d * this.tanHalf()) / this.el.clientHeight;
  }
  private zoomAt(factor: number, px: number, py: number): void {
    const r = this.el.getBoundingClientRect();
    const g = this.goal;
    const ox = (px - r.left - r.width / 2) * this.worldPerPixel(), oy = -(py - r.top - r.height / 2) * this.worldPerPixel();
    const before = g.d;
    g.d = Math.min(this.maxDist(), Math.max(this.minDist, g.d * factor));
    const s = 1 - g.d / before;
    g.x += ox * s;
    g.y += oy * s;
    this.clampGoal();
    this.onUserMove?.();
  }
  private wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    this.zoomAt(Math.exp(Math.max(-120, Math.min(120, dy)) * 0.0016), e.clientX, e.clientY);
  };
  private down = (e: PointerEvent): void => {
    // A finger whose release was never reported (it ended over a button, or the browser took the gesture) must not be
    // left behind: with a ghost in the list every later touch would be read as a pinch against it.
    if (e.isPrimary) { this.pointers.clear(); this.pinch = 0; }
    try { this.el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) this.moved = 0;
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
        const w = this.worldPerPixel();
        this.goal.x -= dx * w;
        this.goal.y += dy * w;
        this.clampGoal();
        this.onUserMove?.();
      }
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (this.pinch > 8 && d > 8) this.zoomAt(Math.min(1.5, Math.max(0.67, this.pinch / d)), (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      this.pinch = d;
    }
  };
  private up = (e: PointerEvent): void => {
    const had = this.pointers.delete(e.pointerId);
    if (had && this.pointers.size === 0 && this.moved <= 6 && e.type === 'pointerup') this.onTap?.(e.clientX, e.clientY);
    if (this.pointers.size < 2) this.pinch = 0;
  };
}
