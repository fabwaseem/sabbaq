const FORCE_MS = 25_000;
const DEFAULT_DRAIN_MS = 9_000;

type DrainGlobal = typeof globalThis & { __sabbaqDraining?: boolean };

type HardClosable = { closeAllConnections?: () => void };

let startedAt = 0;
let forceTimer: NodeJS.Timeout | null = null;
let inFlight = 0;
let announcedExit = false;
const tracked = new WeakSet<object>();
const servers: HardClosable[] = [];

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

export function noteRequest(res: { on?: (event: string, listener: () => void) => void } | null | undefined): void {
  if (!res || tracked.has(res)) return;
  tracked.add(res);
  inFlight += 1;
  let settled = false;
  const done = () => {
    if (settled) return;
    settled = true;
    inFlight -= 1;
  };
  res.on?.("finish", done);
  res.on?.("close", done);
}

export function inFlightCount(): number {
  return inFlight;
}

export function rememberServer(server: HardClosable): void {
  if (!servers.includes(server)) servers.push(server);
}

export function announceExit(): void {
  if (announcedExit) return;
  announcedExit = true;
  console.log("exiting 0");
  process.exitCode = 0;
}

export function flushLogs(): Promise<void> {
  return new Promise((resolve) => {
    let left = 2;
    const done = () => {
      left -= 1;
      if (left <= 0) resolve();
    };
    try {
      process.stdout.write("", done);
    } catch {
      done();
    }
    try {
      process.stderr.write("", done);
    } catch {
      done();
    }
  });
}

/** Registered before Nest's hooks so the flag is set before onModuleDestroy. */
export function armShutdownSignals(): void {
  const arm = () => {
    if (startedAt) return;
    startedAt = Date.now();
    markDraining();
    if (!forceTimer) {
      forceTimer = setTimeout(() => {
        for (const server of servers) {
          try {
            server.closeAllConnections?.();
          } catch {
            /* already gone */
          }
        }
        announceExit();
        void flushLogs().finally(() => process.exit(process.exitCode));
      }, FORCE_MS);
    }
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
  inFlight = 0;
  announcedExit = false;
  servers.length = 0;
  if (forceTimer) clearTimeout(forceTimer);
  forceTimer = null;
  (globalThis as DrainGlobal).__sabbaqDraining = false;
}
