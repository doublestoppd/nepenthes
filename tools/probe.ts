// Grow a plant in the engine alone and print what the stems do.
import { advance, createPlant, allPitchers } from '../src/engine/grow';
import { DEFAULT_PARAMS } from '../src/engine/types';
import { terrainY } from '../src/engine/world';
const seed = Number(process.argv[2] ?? 7), support = Number(process.argv[3] ?? 1), days = Number(process.argv[4] ?? 120);
const st = createPlant(seed, { ...DEFAULT_PARAMS, support });
const t0 = Date.now();
for (let d = 0; d < days; d++) {
  Object.assign(st.care, { water: 0.9, mist: 0.9, food: 0.8 });
  advance(st, 1);
  if ((d + 1) % 20 === 0 || d === days - 1) {
    const rows = st.axes.map((a) => {
      let top = -9, far = 0, low = 9, pins = 0, len = 0, bad = 0;
      a.nodes.forEach((n, k) => {
        top = Math.max(top, n.pos[1]);
        far = Math.max(far, Math.hypot(n.pos[0], n.pos[2]));
        low = Math.min(low, n.pos[1] - terrainY(n.pos[0], n.pos[2]));
        if (n.pin) pins++;
        if (k > 0) len += Math.hypot(n.pos[0] - a.nodes[k - 1]!.pos[0], n.pos[1] - a.nodes[k - 1]!.pos[1], n.pos[2] - a.nodes[k - 1]!.pos[2]);
        if (!n.pos.every(Number.isFinite)) bad++;
      });
      const tip = a.nodes[a.nodes.length - 1]!.pos;
      return `${a.kind[0]}${a.id} n=${a.nodes.length} len=${len.toFixed(2)} top=${top.toFixed(2)} far=${far.toFixed(2)} low=${low.toFixed(3)} pins=${pins} tip=(${tip.map((x) => x.toFixed(2))})${bad ? ' BAD' + bad : ''}${a.ended ? ' ended' : ''}`;
    });
    console.log(`day ${d + 1} pitchers ${allPitchers(st).length} | ` + rows.join(' | '));
  }
}
console.log('ms', Date.now() - t0);
