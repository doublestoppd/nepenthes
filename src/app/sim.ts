// Main-thread side of the simulation. The plant grows in a worker; this class keeps the main thread's copy of it up to
// date (the same object throughout, changed in place) and passes on care actions and mesh requests. If a worker cannot
// be started, or dies, the same code runs on the main thread instead: slower frames, same plant.
import { swayRoom, type SwayRoom } from '../engine/grow';
import type { PlantState } from '../engine/types';
import type { Vec3 } from '../core/vec';
import { getDetail } from '../geom/detail';
import { type BuildReq, type BuildResult, type FromSim, type Op, type ToSim, applyOp, SimCore } from './simCore';

export class Sim {
  /** the main thread's copy of the plant */
  plant!: PlantState;
  /** free space round each leaf and pitcher, as last measured */
  rooms = new Map<number, SwayRoom>();
  /** changes on every new plant: answers that belong to an earlier plant are dropped */
  gen = 0;
  /** true while the work is done in a worker */
  threaded = false;
  /** running average of the time the background takes to rebuild the growing organs once, ms */
  buildMs = 0;
  private worker: Worker | null = null;
  private local: SimCore | null = null;
  private inFlight = 0;
  private seq = 0;
  private onBuilt: ((r: BuildResult[]) => void) | null = null;
  private onSaved: ((json: string) => void) | null = null;

  constructor(useWorker: boolean) {
    if (useWorker && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<FromSim>) => this.receive(e.data);
        this.worker.onerror = () => this.fallBack();
        this.threaded = true;
      } catch {
        this.worker = null;
      }
    }
    if (!this.worker) this.local = new SimCore();
  }

  /** The worker failed: carry on from the copy held here. */
  private fallBack(): void {
    if (!this.worker) return;
    this.worker.terminate();
    this.worker = null;
    this.threaded = false;
    this.local = new SimCore();
    this.setPlant(this.plant);
  }

  private send(m: ToSim): void {
    if (this.worker) this.worker.postMessage(m);
    else {
      const out = this.local!.handle(m);
      if (out) this.receive(out.reply);
    }
  }

  /** Start from this plant (a new seed, a loaded game). */
  setPlant(plant: PlantState): void {
    this.plant = plant;
    this.gen++;
    this.inFlight = 0;
    this.buildSentAt = 0;
    this.seq = 0;
    this.rooms = swayRoom(plant);
    // on the main thread the core works on this very object; a worker gets its own copy
    this.send({ type: 'init', gen: this.gen, plant });
  }

  /** Ask for the plant to be grown on to `target` days. Days already asked for are not asked for twice. */
  advanceTo(target: number, lightDir: Vec3): void {
    // One request at a time. If the worker has not answered the last one, this one waits and the next covers the days
    // of both: otherwise a worker slower than the screen would be sent more every frame than it can ever work off,
    // and would still be catching up long after growth was paused.
    if (this.worker && this.inFlight > 1e-9) return;
    const days = target - (this.plant.time + this.inFlight);
    if (days < 1e-6) return;
    this.inFlight += days;
    this.advSentAt = performance.now();
    this.send({ type: 'advance', gen: this.gen, days, lightDir });
  }

  /** A care action. It is applied to the copy here at once, so the screen reacts without waiting. */
  op(op: Op): void {
    if (this.worker) applyOp(this.plant, op);
    this.send({ type: 'op', gen: this.gen, seq: ++this.seq, op });
  }

  private advSentAt = 0;
  /** seconds a growth request takes to come back, smoothed */
  private turnaround = 0;
  /** How far ahead of the screen, in seconds, growth should be asked for so that it never has to wait for an answer. */
  get lead(): number {
    return Math.min(1.5, Math.max(0.12, this.turnaround * 2.5));
  }
  private buildSentAt = 0;
  /** True while a request for meshes is still unanswered (one at a time; an answer three seconds late is given up on). */
  get busy(): boolean {
    return this.buildSentAt > 0 && performance.now() - this.buildSentAt < 3000;
  }

  /** Ask for organ meshes at time t; the answer comes through `built`. */
  build(t: number, reqs: BuildReq[], built: (r: BuildResult[]) => void): void {
    this.onBuilt = built;
    this.buildSentAt = performance.now();
    this.send({ type: 'build', gen: this.gen, t, detail: getDetail(), reqs });
  }

  /** The plant as saved text, produced off the main thread. */
  serialise(done: (json: string) => void): void {
    this.onSaved = done;
    this.send({ type: 'save', gen: this.gen });
  }

  private receive(m: FromSim): void {
    if (m.gen !== this.gen) return;
    if (m.type === 'built') {
      this.buildSentAt = 0;
      this.buildMs += (m.ms - this.buildMs) * 0.1;
      return this.onBuilt?.(m.results);
    }
    if (m.type === 'saved') return this.onSaved?.(m.json);
    if (m.days > 0 && this.advSentAt > 0) {
      this.turnaround += ((performance.now() - this.advSentAt) / 1000 - this.turnaround) * 0.2;
      this.advSentAt = 0;
    }
    this.inFlight = Math.max(0, this.inFlight - m.days);
    if (m.rooms) {
      this.rooms = new Map();
      for (const [id, leaf, pitcher] of m.rooms) this.rooms.set(id, { leaf, pitcher });
    }
    const st = this.plant;
    // on the main thread the core has already changed this very object
    if (!this.worker) return;
    st.time = m.time;
    st.nextId = m.nextId;
    st.nextRow = m.nextRow;
    st.nextBranchCheck = m.nextBranchCheck;
    st.nextFlowerAt = m.nextFlowerAt;
    st.fedCount = m.fedCount;
    // care levels: a report made before the latest care action reached the worker would undo it on screen for a moment
    if (m.seq >= this.seq) st.care = m.care;
    for (const [i, axis] of m.axes) st.axes[i] = axis;
  }

  dispose(): void {
    this.worker?.terminate();
  }
}
