import { describe, expect, it } from 'vitest';
import { auditPlant } from './audit';
import { advance, createPlant } from './grow';

const SEEDS = [7, 11, 21, 33, 5, 64];

describe('collision audit', () => {
  it('reports how often parts pass through each other', () => {
    const show = !!(globalThis as { process?: { env?: Record<string, string> } }).process?.env?.AUDIT;
    const rows: Record<string, number>[] = [];
    const total: Record<string, number> = {};
    for (const seed of SEEDS) {
      const st = createPlant(seed);
      st.care.carefree = true;
      for (const day of [45, 80, 120]) {
        while (st.time < day) advance(st, 1);
        const a = auditPlant(st) as unknown as Record<string, number>;
        rows.push({ seed, day, ...a });
        for (const k in a) total[k] = (total[k] ?? 0) + a[k]!;
      }
    }
    if (show) console.table(rows);
    if (show) console.log('TOTAL', JSON.stringify(total));
    expect(total.leaves).toBeGreaterThan(100);
    expect(total.pitchers).toBeGreaterThan(200);
    // Organs are placed clear of what is round them, but then ride with a stem that bends, and nothing yet moves them
    // apart again: a few end up touching. These limits record how rare that is, so a change that makes it worse shows.
    expect(total.pitcherPitcher! + total.pitcherStem! + total.pitcherBar! + total.pitcherSolid!).toBeLessThanOrEqual(6);
    expect(total.leafPitcher).toBeLessThanOrEqual(9);
    expect(total.leafBar).toBeLessThanOrEqual(18);
    expect(total.leafSolid).toBe(0);
    expect(total.tendrilSolid).toBeLessThanOrEqual(2);
    expect(total.tendrilPitcher).toBeLessThanOrEqual(5);
    expect(total.leafStem).toBeLessThanOrEqual(9);
    expect(total.tendrilBar).toBeLessThanOrEqual(26);
    expect(total.leafLeaf! + total.tendrilLeaf!).toBeLessThanOrEqual(28);
  });
});

describe('sway room', () => {
  it('is measured for every live leaf and is tight where organs are close', async () => {
    const { swayRoom, SWAY_ROOM_MAX } = await import('./grow');
    const st = createPlant(7);
    st.care.carefree = true;
    while (st.time < 80) advance(st, 1);
    const rooms = swayRoom(st);
    const vals = [...rooms.values()];
    expect(vals.length).toBeGreaterThan(20);
    for (const v of vals) {
      expect(v.leaf).toBeGreaterThanOrEqual(0);
      expect(v.pitcher).toBeLessThanOrEqual(SWAY_ROOM_MAX);
    }
    expect(vals.some((v) => v.pitcher < 0.02)).toBe(true);
  });
});
