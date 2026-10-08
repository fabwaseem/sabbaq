const PRODUCT_ON = new Set(["1", "true", "yes", "on"]);
const SCHEDULER_OFF = new Set(["0", "false", "no", "off"]);

type Env = {
  PRODUCT_MODE?: string;
  SCHEDULER_ENABLED?: string;
  DEMO_PASSWORD?: string;
  [key: string]: string | undefined;
};

function currentEnv(): Env {
  const proc = (globalThis as { process?: { env?: Env } }).process;
  return proc?.env ?? {};
}

/**
 * Product deployment flag. Unset, blank, and every value outside the on-set
 * stay in demo mode so a typo cannot change the live demo.
 */
export function productMode(env: Env = currentEnv()): boolean {
  const raw = (env.PRODUCT_MODE ?? "").trim().toLowerCase();
  return PRODUCT_ON.has(raw);
}

/**
 * In-process SLA and token-health timer. Unset or blank keeps today's timer.
 * Only an explicit off value stops it.
 */
export function schedulerEnabled(env: Env = currentEnv()): boolean {
  const raw = env.SCHEDULER_ENABLED;
  if (raw === undefined) return true;
  const value = raw.trim().toLowerCase();
  if (!value) return true;
  return !SCHEDULER_OFF.has(value);
}

/** Shared dashboard password. Real email logins are a separate path. */
export function sharedDemoPasswordAccepted(password: string, env: Env = currentEnv()): boolean {
  if (productMode(env)) return false;
  return password === (env.DEMO_PASSWORD || "demo");
}

/** Prisma demo seed and the API's ensureSeed(). Product mode skips both. */
export function demoSeedEnabled(env: Env = currentEnv()): boolean {
  return !productMode(env);
}
