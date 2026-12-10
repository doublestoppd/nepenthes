import { describe, expect, it } from 'vitest';
import { advance, createPlant } from '../engine/grow';
import type { PlantState } from '../engine/types';
import { MeshBuilder } from '../geom/mesh';
import { buildLeafUnit } from '../plantmesh/assemble';
import { type FromSim, type StateMsg, type ToSim, SimCore } from './simCore';

/** Stands in for the worker boundary: every message is copied, as postMessage does. */
function harness(seed: number) {
  const core = new SimCore();
  const mirror = createPlant(seed);
  mirror.care.carefree = true;
  const send = (m: ToSim): FromSim | null => {
    const out = core.handle(structuredClone(m));
    return out ? structuredClone(out.reply) : null;
  };
  const apply = (m: StateMsg): void => {
    Object.assign(mirror, { time: m.time, care: m.care, nextId: m.nextId, nextRow: m.nextRow, nextBranchCheck: m.nextBranchCheck, nextFlowerAt: m.nextFlowerAt, fedCount: m.fedCount });
    for (const [i, a] of m.axes) mirror.axes[i] = a;
  };
  send({ type: 'init', gen: 1, plant: mirror });
  return { core, mirror, send, apply };
}

/** The copy shows the same plant: the same stems, nodes and organs, each within half a millimetre of where it is. */
function same(a: PlantState, b: PlantState): void {
  expect(a.time).toBeCloseTo(b.time, 9);
  expect(a.axes.length).toBe(b.axes.length);
  a.axes.forEach((ax, i) => {
    const bx = b.axes[i]!;
    expect(ax.nodes.length).toBe(bx.nodes.length);
    ax.nodes.forEach((n, k) => {
      const m = bx.nodes[k]!;
      for (let c = 0; c < 3; c++) expect(Math.abs(n.pos[c]! - m.pos[c]!)).toBeLessThan(0.0006);
      expect(n.leaf?.id).toBe(m.leaf?.id);
      expect(n.leaf?.tendril?.pitcher?.id).toBe(m.leaf?.tendril?.pitcher?.id);
      expect(n.leaf?.dieAt).toBe(m.leaf?.dieAt);
    });
  });
}

describe('simulation core', () => {
  it('keeps the copy on the main thread identical to the plant it grows, sending only stems that changed', () => {
    const h = harness(7);
    let whole = 0, reports = 0;
    for (let i = 0; i < 70 * 20; i++) {
      const m = h.send({ type: 'advance', gen: 1, days: 0.05, lightDir: [0, 0.6, 0.8] }) as StateMsg;
      h.apply(m);
      reports++;
      if (m.axes.length) whole++;
      if (i === 600) h.apply(h.send({ type: 'op', gen: 1, seq: 1, op: { kind: 'water' } }) as StateMsg);
    }
    const saved = JSON.parse((h.send({ type: 'save', gen: 1 }) as { json: string }).json) as PlantState;
    same(h.mirror, saved);
    expect(h.mirror.time).toBeGreaterThan(69);
    // a stem is sent again only when something in it has moved or changed enough to see
    expect(whole / reports).toBeLessThan(0.6);
  });

  it('grows the same plant as the engine called directly', () => {
    const h = harness(21);
    const direct: PlantState = createPlant(21);
    direct.care.carefree = true;
    for (let i = 0; i < 400; i++) {
      h.apply(h.send({ type: 'advance', gen: 1, days: 0.1, lightDir: [0, 0.6, 0.8] }) as StateMsg);
      advance(direct, 0.1, { lightDir: [0, 0.6, 0.8] });
    }
    same(h.mirror, direct);
  });

  it('builds the same organ mesh as the main thread would, and reports organs that are gone', () => {
    const h = harness(7);
    for (let i = 0; i < 300; i++) h.apply(h.send({ type: 'advance', gen: 1, days: 0.1, lightDir: [0, 0.6, 0.8] }) as StateMsg);
    const leaf = h.mirror.axes[0]!.nodes.map((n) => n.leaf).filter((l) => l && l.bornAt < 25)[3]!;
    const r = h.send({ type: 'build', gen: 1, t: 26.5, detail: 0, reqs: [{ key: 'L' + leaf.id, sig: 'x' }, { key: 'L99999', sig: 'y' }] }) as { results: { found: boolean; sig: string; solid: { position: Float32Array } | null }[] };
    const solid = new MeshBuilder(1 << 13, 1 << 15), sheet = new MeshBuilder(1 << 11, 1 << 13);
    // (free room round the leaf only scales its sway, not its shape)
    buildLeafUnit(solid, sheet, leaf, 26.5);
    expect(r.results[0]!.found).toBe(true);
    expect(r.results[0]!.sig).toBe('x');
    expect(Array.from(r.results[0]!.solid!.position)).toEqual(Array.from(solid.finish().position));
    expect(r.results[1]!.found).toBe(false);
  });

  it('ignores messages meant for an earlier plant', () => {
    const h = harness(3);
    expect(h.send({ type: 'advance', gen: 0, days: 1, lightDir: [0, 1, 0] })).toBeNull();
  });
});
