import { describe, expect, it } from 'vitest';
import { MeshBuilder } from '../geom/mesh';
import { axisPath, buildPlant, pitcherFrameAt } from '../plantmesh/assemble';
import { leafMidrib } from '../geom/leaf';
import { advance, allLeaves, allPitchers, createPlant, feedPitcher, livePitchers, pitcherSpheres, plantStage } from './grow';
import { segSegDist } from './collide';
import { canFeed, leafPose } from './timeline';
import type { PlantState } from './types';
import { solidPenetration, supportStems, WORLD } from './world';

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

  it('never moves a finished part when the plant grows further', () => {
    const st = grow(7, 60);
    const snapshot = JSON.stringify(st.axes[0]!.nodes.slice(0, 12));
    const path60 = axisPath(st.axes[0]!, 40)!;
    for (let d = 0; d < 60; d++) {
      st.care.water = st.care.mist = 0.9;
      advance(st, 1);
    }
    // stored organs are untouched except for feeding/neglect bookkeeping, which did not happen here
    expect(JSON.stringify(st.axes[0]!.nodes.slice(0, 12))).toEqual(snapshot);
    // and the stem drawn for day 40 is identical when rebuilt from the older, larger plant
    const again = axisPath(st.axes[0]!, 40)!;
    expect(again.pts).toEqual(path60.pts);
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

  it('keeps pitchers out of the pot wall, the soil, the trellis and each other', () => {
    for (const seed of [3, 8, 21]) {
      const st = grow(seed, 120);
      const live = livePitchers(st);
      const bars = supportStems();
      const sph = live.map((x) => pitcherSpheres(x.pitcher.shape, x.pitcher.frame));
      for (const s of sph) {
        for (const q of s) expect(solidPenetration(q.c, q.r * 0.92)).toBeLessThan(0.004);
        for (let i = 0; i + 1 < s.length; i++) for (const b of bars) expect(segSegDist(s[i]!.c, s[i + 1]!.c, b.a, b.b)).toBeGreaterThan(Math.max(s[i]!.r, s[i + 1]!.r) + b.r);
      }
      for (let a = 0; a < sph.length; a++)
        for (let b = a + 1; b < sph.length; b++)
          for (let i = 0; i + 1 < sph[a]!.length; i++)
            for (let j = 0; j + 1 < sph[b]!.length; j++) {
              const d = segSegDist(sph[a]![i]!.c, sph[a]![i + 1]!.c, sph[b]![j]!.c, sph[b]![j + 1]!.c);
              expect(d).toBeGreaterThan(Math.max(sph[a]![i]!.r, sph[a]![i + 1]!.r) + Math.max(sph[b]![j]!.r, sph[b]![j + 1]!.r));
            }
    }
  });

  it('keeps the stem inside the stand and in front of the trellis', () => {
    const st = grow(13, 150);
    for (const axis of st.axes)
      for (const n of axis.nodes) {
        expect(Math.abs(n.pos[0])).toBeLessThan(WORLD.supportHalfW + 0.05);
        expect(n.pos[2]).toBeGreaterThan(WORLD.supportZ);
        expect(n.pos[1]).toBeLessThan(WORLD.supportTopY + 0.1);
      }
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
