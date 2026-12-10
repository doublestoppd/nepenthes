import { describe, expect, it } from 'vitest';
import { advance, createPlant } from '../engine/grow';
import { MeshBuilder } from '../geom/mesh';
import { buildAxis, buildLeafUnit } from './assemble';
import { axisCloud, findPops, leafCloud } from './pops';

function grown() {
  const st = createPlant(7);
  st.care.carefree = true;
  while (st.time < 75) advance(st, 1);
  return st;
}
const env = (globalThis as { process?: { env?: Record<string, string> } }).process?.env ?? {};

/** Largest distance any vertex moves between two builds with the same layout; -1 if the layout differs. */
function moved(a: MeshBuilder, b: MeshBuilder): number {
  if (a.nv !== b.nv) return -1;
  let worst = 0;
  for (let i = 0; i < a.nv * 3; i += 3) worst = Math.max(worst, Math.hypot(a.position[i]! - b.position[i]!, a.position[i + 1]! - b.position[i + 1]!, a.position[i + 2]! - b.position[i + 2]!));
  return worst;
}

describe('growth is continuous', () => {
  it('a leaf starts from nothing and its tendril sets off without a jump', () => {
    const st = grown();
    for (const k of [5, 9, 16, 22]) {
      const leaf = st.axes[0]!.nodes[k]!.leaf!;
      const unit = (t: number) => {
        const s = new MeshBuilder(4096, 16384), sh = new MeshBuilder(2048, 8192);
        buildLeafUnit(s, sh, leaf, t);
        return [s, sh] as const;
      };
      // newborn: everything lies within a millimetre and a half of where it will sit on the stem
      const [s0, sh0] = unit(leaf.bornAt + 1e-5);
      for (const b of [s0, sh0]) for (let i = 0; i < b.nv * 3; i += 3) {
        expect(Math.hypot(b.position[i]! - leaf.anchor[0], b.position[i + 1]! - leaf.anchor[1], b.position[i + 2]! - leaf.anchor[2])).toBeLessThan(0.004);
      }
      // across the moment the tendril starts to lengthen, nothing is added and nothing moves more than growth explains
      const tt = leaf.bornAt + leaf.growDays * 0.45;
      const [a, as] = unit(tt - 1e-4), [b, bs] = unit(tt + 1e-4);
      expect(moved(a, b)).toBeGreaterThanOrEqual(0);
      expect(moved(a, b)).toBeLessThan(0.00008);
      expect(moved(as, bs)).toBeLessThan(0.00008);
    }
  });

  it('the stem does not jump when its tip reaches a node', () => {
    const st = grown();
    const axis = st.axes[0]!;
    for (const k of [4, 12, 19]) {
      const t = axis.nodes[k]!.bornAt;
      const a = new MeshBuilder(), b = new MeshBuilder();
      buildAxis(a, axis, t - 1e-4);
      buildAxis(b, axis, t + 1e-4);
      // a ring is added at the node, so compare the surfaces rather than vertex by vertex
      const pops = findPops(axisCloud(axis), t - 1e-4, t + 1e-4, 2e-4, 0.0002);
      expect(pops).toEqual([]);
      expect(Math.abs(a.nv - b.nv)).toBeLessThanOrEqual(22);
    }
  });

  // The full scan is slow; run it with POPS=1 when working on growth drawing.
  it.skipIf(!env.POPS)('full scan for jumps (report only)', () => {
    const st = grown();
    const axis = st.axes[0]!;
    const report: string[] = [];
    for (const k of [9, 22]) {
      const leaf = axis.nodes[k]!.leaf!;
      const p = leaf.tendril?.pitcher;
      for (const pop of findPops(leafCloud(leaf), leaf.bornAt - 0.2, p ? p.openAt + 4 : leaf.bornAt + leaf.growDays + 6)) {
        report.push(`leaf@node${k} t=${pop.t.toFixed(3)} jump=${(pop.size * 1000).toFixed(2)}mm born+${(pop.t - leaf.bornAt).toFixed(3)}${p ? ` pitcherStart${pop.t >= p.startAt ? '+' : ''}${(pop.t - p.startAt).toFixed(3)}` : ''}`);
      }
    }
    for (const pop of findPops(axisCloud(axis), axis.nodes[18]!.bornAt - 0.5, axis.nodes[20]!.bornAt)) report.push(`stem t=${pop.t.toFixed(3)} jump=${(pop.size * 1000).toFixed(2)}mm`);
    console.log(report.join('\n'));
  }, 900000);
});
