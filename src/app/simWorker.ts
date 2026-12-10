// Worker shell round SimCore: the growth engine and the mesh building of growing organs run here, off the main thread.
import { SimCore, type ToSim } from './simCore';

const core = new SimCore();
const ctx = self as unknown as { onmessage: ((e: { data: ToSim }) => void) | null; postMessage(m: unknown, transfer: ArrayBuffer[]): void };
ctx.onmessage = (e) => {
  const out = core.handle(e.data);
  if (out) ctx.postMessage(out.reply, out.transfer);
};
