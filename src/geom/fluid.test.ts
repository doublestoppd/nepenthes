import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { makePitcherTraits, makePitcherShape } from '../engine/pitcherGen';
import { MeshBuilder, Part } from './mesh';
import { PITCHER_FAMILIES, PitcherForm, buildPitcher, fluidRange } from './pitcher';

describe('pitcher fluid', () => {
  it('stays inside the vessel at every level, for every family', () => {
    let checked = 0;
    for (const family of PITCHER_FAMILIES) for (const upper of [false, true]) for (const seed of [3, 11, 29]) {
      const rng = new Rng(seed);
      const shape = makePitcherShape(rng, makePitcherTraits(rng), { upper, upperness: upper ? 1 : 0, height: 0.12, tendrilRadius: 0.0018, family });
      const pose = { grow: 1, lidOpen: 1, wither: 0 };
      const b = new MeshBuilder(1 << 13, 1 << 15);
      const frame = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;
      buildPitcher(b, shape, pose, frame as never, { radial: 32, rings: 21 }, 0, { weight: 0, rigid: 0 });
      const m = b.finish(), F = new PitcherForm(shape, pose), [lo, hi] = fluidRange(shape);
      expect(lo).toBeLessThan(hi);
      for (let i = 0; i < m.vertexCount; i++) {
        if (Math.round(m.meta[i * 4 + 1]!) !== Part.fluid) continue;
        for (const lv of [0, 0.25, 0.5, 0.75, 1]) {
          const k = 1 - lv, a = lo + (hi - lo) * lv;
          const x = m.position[i * 3]! + m.normal[i * 3]! * k, y = m.position[i * 3 + 1]! + m.normal[i * 3 + 1]! * k, z = m.position[i * 3 + 2]! + m.normal[i * 3 + 2]! * k;
          const c = F.axis(a);
          // level with the axis at that height, and no further out than the outer wall
          expect(Math.abs(y - c[1])).toBeLessThan(1e-6);
          // the outer wall in the direction this vertex lies in
          const dir = Math.atan2(z - c[2], x - c[0]);
          let outer = 0, near = 1e9;
          for (let j = 0; j < 360; j++) {
            const p = F.surface((j / 360) * Math.PI * 2, a, 0);
            const d = Math.abs(Math.atan2(Math.sin(Math.atan2(p[2] - c[2], p[0] - c[0]) - dir), Math.cos(Math.atan2(p[2] - c[2], p[0] - c[0]) - dir)));
            if (d < near) {
              near = d;
              outer = Math.hypot(p[0] - c[0], p[2] - c[2]);
            }
          }
          const r = Math.hypot(x - c[0], z - c[2]);
          if (r > 1e-6) expect(r).toBeLessThanOrEqual(outer * 1.002);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});
