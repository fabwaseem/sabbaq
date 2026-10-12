import { createHash } from "crypto";

const STALE_MS = 90 * 24 * 60 * 60 * 1000;

export function presentLimitKey(key: string, raw: boolean): { prefix: string; suffix: string } {
  const index = key.indexOf(":");
  const prefix = index === -1 ? key : key.slice(0, index);
  const suffix = index === -1 ? "" : key.slice(index + 1);
  if (raw) return { prefix, suffix };
  return { prefix, suffix: createHash("sha256").update(suffix).digest("hex").slice(0, 8) };
}

export function restoreStale(ranAt: Date, now = new Date()): boolean {
  return now.getTime() - ranAt.getTime() > STALE_MS;
}

export async function touchHeartbeat(
  store: { upsert(args: { where: { id: string }; update: { beatAt: Date }; create: { id: string; beatAt: Date } }): Promise<unknown> },
  at = new Date(),
): Promise<void> {
  await store.upsert({ where: { id: "scheduler" }, update: { beatAt: at }, create: { id: "scheduler", beatAt: at } });
}
