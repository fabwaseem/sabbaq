const FORCE_MS = 25_000;
const DEFAULT_DRAIN_MS = 9_000;

type DrainGlobal = typeof globalThis & { __sabbaqDraining?: boolean };

let startedAt = 0;
let forceTimer: NodeJS.Timeout | null = null;

export function isDraining(): boolean {
  return (globalThis as DrainGlobal).__sabbaqDraining === true;
}

export function markDraining(): void {
  (globalThis as DrainGlobal).__sabbaqDraining = true;
}

export function shutdownDrainMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.SHUTDOWN_DRAIN_MS;
  if (raw == null || String(raw).trim() === "") return DEFAULT_DRAIN_MS;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return DEFAULT_DRAIN_MS;
  return value;
}

export function isShutdownSignal(signal?: string): boolean {
  const value = signal?.toUpperCase();
  return value === "SIGTERM" || value === "SIGINT";
}

/** Registered before Nest's hooks so the flag is set before onModuleDestroy. */
export function armShutdownSignals(): void {
  const arm = () => {
    if (startedAt) return;
    startedAt = Date.now();
    markDraining();
    if (!forceTimer) forceTimer = setTimeout(() => process.exit(0), FORCE_MS);
  };
  process.once("SIGTERM", arm);
  process.once("SIGINT", arm);
}

export async function waitForDrain(): Promise<void> {
  if (!startedAt) {
    startedAt = Date.now();
    markDraining();
  }
  const wait = Math.max(0, shutdownDrainMs() - (Date.now() - startedAt));
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

/** Test helper. Does not remove process signal listeners. */
export function resetShutdownState(): void {
  startedAt = 0;
  if (forceTimer) clearTimeout(forceTimer);
  forceTimer = null;
  (globalThis as DrainGlobal).__sabbaqDraining = false;
}
