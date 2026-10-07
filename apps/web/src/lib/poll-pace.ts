/** Simulator looks again quickly after a send, then returns to the page interval. */
export const REPLY_BURST_MS = 280;
export const REPLY_BURST_FOR_MS = 5000;

export function pollInterval(now: number, fastUntil: number, normalMs: number): number {
  return fastUntil > now ? REPLY_BURST_MS : normalMs;
}
