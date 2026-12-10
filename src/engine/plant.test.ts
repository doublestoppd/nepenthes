import { describe, expect, it } from 'vitest';
import { MeshBuilder } from '../geom/mesh';
import { buildPlant, pitcherFrameAt } from '../plantmesh/assemble';
import { leafMidrib } from '../geom/leaf';
import { advance, allLeaves, allPitchers, createPlant, feedPitcher, livePitchers, pitcherSpheres, plantStage } from './grow';
import { canFeed, leafPose } from './timeline';
import { type PlantState, DEFAULT_PARAMS } from './types';
import { solidPenetration, WORLD } from './world';

function grow(seed: number, days: number, care = true): PlantState {
  const st = createPlant(seed);
  for (let d = 0; d < days; d++) {
    if (care) {
      st.care.water = 0.9;
      st.care.mist = 0.9;
      st.care.food = 0.8;
    }
    advance(st, 1);
  }
  return st;
}

describe('growth engine', () => {
  it('is deterministic for a seed', () => {
    const a = grow(42, 80), b = grow(42, 80);
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
  });

  it('gives different plants for different seeds', () => {
    const a = grow(1, 40), b = grow(2, 40);
    expect(JSON.stringify(a.genome)).not.toEqual(JSON.stringify(b.genome));
    expect(a.axes[0]!.nodes[5]!.pos).not.toEqual(b.axes[0]!.nodes[5]!.pos);
  });

  it('does not depend on how time is sliced', () => {
    const a = createPlant(9), b = createPlant(9);
    for (let d = 0; d < 50; d++) {
      a.care.water = b.care.water = 0.9;
      a.care.mist = b.care.mist = 0.9;
      a.care.food = b.care.food = 0.8;
      advance(a, 1);
      for (let i = 0; i < 4; i++) advance(b, 0.25);
    }
    expect(a.axes[0]!.nodes.length).toEqual(b.axes[0]!.nodes.length);
    expect(a.axes[0]!.nodes.map((n) => n.pos)).toEqual(b.axes[0]!.nodes.map((n) => n.pos));
  });

  it('bends its stems without stretching them, and never lets them sink into the ground', () => {
    for (const support of [1, 0]) {
      const st = createPlant(7, { ...DEFAULT_PARAMS, support });
      for (let d = 0; d < 110; d++) {
        st.care.water = st.care.mist = 0.9;
        st.care.food = 0.8;
        advance(st, 1);
      }
      for (const axis of st.axes)
        axis.nodes.forEach((n, k) => {
          expect(n.pos.every(Number.isFinite)).toBe(true);
          expect(solidPenetration(n.pos, n.radius)).toBeLessThan(0.006);
          if (k > 0) {
            const p = axis.nodes[k - 1]!.pos, grown = Math.hypot(n.rv![0], n.rv![1], n.rv![2]);
            expect(Math.hypot(n.pos[0] - p[0], n.pos[1] - p[1], n.pos[2] - p[2])).toBeCloseTo(grown, 6);
          }
        });
    }
  });

  it('survives a save and reload unchanged', () => {
    const st = grow(11, 70);
    const re = JSON.parse(JSON.stringify(st)) as PlantState;
    const m1 = new MeshBuilder(), s1 = new MeshBuilder(), m2 = new MeshBuilder(), s2 = new MeshBuilder();
    buildPlant(st, st.time, m1, s1);
    buildPlant(re, re.time, m2, s2);
    expect(m2.nv).toEqual(m1.nv);
    expect(Array.from(m2.position.subarray(0, 300))).toEqual(Array.from(m1.position.subarray(0, 300)));
    advance(st, 20);
    advance(re, 20);
    expect(JSON.stringify(re)).toEqual(JSON.stringify(st));
  });

  it('goes from rosette to climbing vine and makes pitchers', () => {
    const st = grow(5, 130);
    const main = st.axes[0]!;
    expect(plantStage(st, 5)).toBe('seedling');
    expect(main.nodes.length).toBeGreaterThan(main.rosetteNodes + 8);
    const top = Math.max(...main.nodes.map((n) => n.pos[1]));
    expect(top).toBeGreaterThan(0.4);
    const ps = allPitchers(st);
    expect(ps.length).toBeGreaterThan(8);
    expect(ps.some((p) => p.pitcher.upper)).toBe(true);
    expect(ps.some((p) => !p.pitcher.upper)).toBe(true);
    expect(livePitchers(st).length).toBeGreaterThan(2);
  });

  it('joins every organ to its parent exactly', () => {
    const st = grow(3, 90);
    for (const t of [20, 47.3, 90]) {
      for (const leaf of allLeaves(st)) {
        if (t < leaf.bornAt || t >= leaf.shedAt || !leaf.tendril) continue;
        const m = leafMidrib(leaf.shape, leaf, leafPose(leaf, t));
        const tip = m.p[m.p.length - 1]!;
        const f = pitcherFrameAt(leaf, t)!;
        expect(f.tip).toEqual(tip);
        // tendril control point 0 is the final leaf tip, the last one is the pitcher base
        const full = leafMidrib(leaf.shape, leaf, { grow: 1, wither: 0 });
        expect(leaf.tendril.pts[0]).toEqual(full.p[full.p.length - 1]);
        if (leaf.tendril.pitcher) expect(leaf.tendril.pts[leaf.tendril.pts.length - 1]).toEqual(leaf.tendril.pitcher.frame.o);
      }
    }
  });

  it('keeps pitchers out of the ground', () => {
    for (const seed of [3, 8, 21]) {
      const st = grow(seed, 120);
      for (const x of livePitchers(st)) for (const q of pitcherSpheres(x.pitcher.shape, x.pitcher.frame)) expect(solidPenetration(q.c, q.r * 0.92)).toBeLessThan(0.004);
    }
  });

  it('climbs the shrub and is held there by its tendrils', () => {
    const st = grow(13, 150);
    const main = st.axes[0]!;
    expect(Math.max(...main.nodes.map((n) => n.pos[1]))).toBeGreaterThan(0.8);
    expect(main.nodes.filter((n) => n.pin).length).toBeGreaterThan(3);
    for (const axis of st.axes) for (const n of axis.nodes) expect(n.pos[1]).toBeLessThan(WORLD.supportTopY + 0.15);
  });

  it('cannot hold itself up for long with nothing to climb: the vine falls over and trails', () => {
    const st = createPlant(13, { ...DEFAULT_PARAMS, support: 0 });
    let tallest = 0;
    for (let d = 0; d < 150; d++) {
      st.care.water = st.care.mist = 0.9;
      st.care.food = 0.8;
      advance(st, 1);
      tallest = Math.max(tallest, ...st.axes[0]!.nodes.map((n) => n.pos[1]));
    }
    const main = st.axes[0]!;
    // it stood for a while, then came down: most of its length now lies low, well away from the roots
    expect(tallest).toBeGreaterThan(0.3);
    expect(main.nodes.filter((n) => n.pos[1] < 0.2).length).toBeGreaterThan(main.nodes.length * 0.6);
    expect(Math.max(...main.nodes.map((n) => Math.hypot(n.pos[0], n.pos[2])))).toBeGreaterThan(0.4);
    expect(main.nodes.some((n) => n.pin)).toBe(false);
  });

  it('feeds only mature pitchers, and only every few days', () => {
    const st = grow(5, 60);
    // (the one with the most life left, so it is still mature when it is fed again below)
    const ready = livePitchers(st).filter((x) => canFeed(x.pitcher, st.time)).sort((p, q) => q.pitcher.dieAt - p.pitcher.dieAt)[0];
    expect(ready).toBeDefined();
    const bud = allPitchers(st).find((x) => st.time < x.pitcher.openAt);
    if (bud) expect(feedPitcher(st, bud.pitcher.id)).toBe(false);
    expect(feedPitcher(st, ready!.pitcher.id)).toBe(true);
    expect(feedPitcher(st, ready!.pitcher.id)).toBe(false);
    st.care.water = st.care.mist = 0.9;
    advance(st, 3.5);
    expect(feedPitcher(st, ready!.pitcher.id)).toBe(true);
  });

  it('slows down when neglected', () => {
    const cared = grow(17, 90, true), neglected = grow(17, 90, false);
    expect(neglected.axes[0]!.nodes.length).toBeLessThan(cared.axes[0]!.nodes.length);
    expect(neglected.care.health).toBeLessThan(0.4);
  });

  it('flowers when mature', () => {
    const st = grow(5, 200);
    expect(st.axes.reduce((n, a) => n + a.flowers.length, 0)).toBeGreaterThan(0);
  });
});

describe('care-free mode', () => {
  it('keeps a neglected plant healthy and growing like a well-tended one', () => {
    const free = createPlant(5);
    free.care.carefree = true;
    const neglected = createPlant(5);
    for (let d = 0; d < 80; d++) {
      advance(free, 1);
      advance(neglected, 1);
    }
    expect(free.care.health).toBeGreaterThan(0.95);
    expect(free.care.water).toBeGreaterThanOrEqual(0.9);
    expect(allLeaves(free).length).toBeGreaterThan(allLeaves(neglected).length);
  });
});
