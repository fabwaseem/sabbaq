import { HttpException } from "@nestjs/common";
import { DEMO_LIMITS, type RateLimiter } from "../demo/demo-request";

export const RATE_LIMIT_STORE = "RATE_LIMIT_STORE";

/** Public POST budgets. Windows are fixed so every API process shares one counter. */
export const PUBLIC_LIMITS = {
  authWindowMs: 15 * 60 * 1000,
  forgotIp: 20,
  forgotEmail: 5,
  resetIp: 10,
  acceptIp: 10,
  impersonateIp: 20,
  signupIp: 10,
  signupEmail: 3,
  verifyIp: 10,
  magicIp: 20,
  magicEmail: 5,
  /** Shared demo password. A booth can retry; a script cannot grind it. */
  demoPasswordIp: 60,
  webhookWindowMs: 60 * 1000,
  /** High on purpose. Meta retries a 429, so normal bursts must stay under this. */
  webhookIp: 6_000,
} as const;

export class TooManyRequestsException extends HttpException {
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super({ message }, 429);
    this.retryAfterSeconds = Math.max(1, Math.floor(retryAfterSeconds));
  }
}

export interface RateWindowStore {
  count(key: string, now: number, windowMs: number): Promise<number>;
  add(key: string, now: number, windowMs: number): Promise<number>;
  retryAfter(now: number, windowMs: number, keys: string[]): Promise<number>;
}

export interface RateLimitSql {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

export function bucketStart(now: number, windowMs: number): number {
  if (windowMs <= 0) return now;
  return Math.floor(now / windowMs) * windowMs;
}

export function fixedRetryAfter(now: number, windowMs: number): number {
  const start = bucketStart(now, windowMs);
  return Math.max(1, Math.ceil((start + windowMs - now) / 1000));
}

/** Counts hits inside a sliding window. Used when a test does not pass a store. */
export class SlidingWindowStore implements RateWindowStore {
  private readonly hits = new Map<string, number[]>();

  async count(key: string, now: number, windowMs: number): Promise<number> {
    const fresh = (this.hits.get(key) ?? []).filter((stamp) => now - stamp < windowMs);
    this.hits.set(key, fresh);
    return fresh.length;
  }

  async add(key: string, now: number, windowMs: number): Promise<number> {
    const rows = this.hits.get(key) ?? [];
    rows.push(now);
    this.hits.set(key, rows);
    return rows.filter((stamp) => now - stamp < windowMs).length;
  }

  async retryAfter(now: number, windowMs: number, keys: string[]): Promise<number> {
    let oldest: number | null = null;
    for (const key of keys) {
      for (const stamp of this.hits.get(key) ?? []) {
        if (now - stamp >= windowMs) continue;
        if (oldest === null || stamp < oldest) oldest = stamp;
      }
    }
    return Math.max(1, Math.ceil(((oldest ?? now) + windowMs - now) / 1000));
  }
}

/** One row per key per window. Same rule as the Postgres counter. */
export class MemoryFixedWindowStore implements RateWindowStore {
  private readonly rows = new Map<string, number>();

  async count(key: string, now: number, windowMs: number): Promise<number> {
    return this.rows.get(this.id(key, now, windowMs)) ?? 0;
  }

  async add(key: string, now: number, windowMs: number): Promise<number> {
    const id = this.id(key, now, windowMs);
    const next = (this.rows.get(id) ?? 0) + 1;
    this.rows.set(id, next);
    return next;
  }

  async retryAfter(now: number, windowMs: number): Promise<number> {
    return fixedRetryAfter(now, windowMs);
  }

  private id(key: string, now: number, windowMs: number): string {
    return `${key}@${bucketStart(now, windowMs)}`;
  }
}

function asCount(value: unknown): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function firstCount(rows: unknown): number {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const row = rows[0];
  if (!row || typeof row !== "object") return 0;
  return asCount((row as { count?: unknown }).count);
}

/**
 * Fixed-window counters in Postgres. INSERT ... ON CONFLICT is one atomic
 * increment, so two API processes cannot both sneak under the limit.
 */
export class PostgresRateWindowStore implements RateWindowStore {
  private sweeping = false;

  constructor(private readonly db: RateLimitSql) {}

  async count(key: string, now: number, windowMs: number): Promise<number> {
    const start = new Date(bucketStart(now, windowMs));
    const rows = await this.db.$queryRaw`
      SELECT "count" FROM "RateLimitCounter" WHERE "key" = ${key} AND "windowStart" = ${start}
    `;
    return firstCount(rows);
  }

  async add(key: string, now: number, windowMs: number): Promise<number> {
    const start = new Date(bucketStart(now, windowMs));
    const rows = await this.db.$queryRaw`
      INSERT INTO "RateLimitCounter" ("key", "windowStart", "count")
      VALUES (${key}, ${start}, 1)
      ON CONFLICT ("key", "windowStart")
      DO UPDATE SET "count" = "RateLimitCounter"."count" + 1
      RETURNING "count"
    `;
    void this.sweep(now);
    const count = firstCount(rows);
    return count > 0 ? count : 1;
  }

  async retryAfter(now: number, windowMs: number): Promise<number> {
    return fixedRetryAfter(now, windowMs);
  }

  private async sweep(now: number): Promise<void> {
    if (this.sweeping || Math.random() >= 0.02) return;
    this.sweeping = true;
    try {
      const cutoff = new Date(now - 48 * 60 * 60 * 1000);
      await this.db.$executeRaw`
        DELETE FROM "RateLimitCounter" WHERE "windowStart" < ${cutoff}
      `;
    } catch {
      // A full table is not a reason to fail the request. The next write can try.
    } finally {
      this.sweeping = false;
    }
  }
}

export interface LimitCheck {
  key: string;
  limit: number;
  windowMs: number;
}

export type LimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Increments every check. A store error allows the request: a database blip
 * must not lock the demo or make Meta retry a webhook.
 */
export async function take(
  store: RateWindowStore,
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  try {
    const count = await store.add(key, now, windowMs);
    if (count <= limit) return { allowed: true, retryAfterSeconds: 0 };
    const retryAfterSeconds = await store.retryAfter(now, windowMs, [key]);
    return { allowed: false, retryAfterSeconds: Math.max(1, retryAfterSeconds) };
  } catch {
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export async function enforceLimits(store: RateWindowStore, checks: LimitCheck[], now = Date.now()): Promise<LimitDecision> {
  for (const check of checks) {
    const decision = await take(store, check.key, check.limit, check.windowMs, now);
    if (!decision.allowed) return { allowed: false, retryAfterSeconds: decision.retryAfterSeconds };
  }
  return { allowed: true };
}

/** Short demo-form windows, backed by whatever store the API was given. */
export function limiterForDemo(store: RateWindowStore): RateLimiter {
  return {
    async allow(bucket, key, now) {
      const windowMs = bucket === "ip" ? DEMO_LIMITS.ipWindowMs : DEMO_LIMITS.phoneWindowMs;
      const limit = bucket === "ip" ? DEMO_LIMITS.ipRequests : DEMO_LIMITS.phoneRequests;
      const decision = await take(store, `demo:${bucket}:${key}`, limit, windowMs, now);
      return decision.allowed;
    },
    retryAfter(bucket, now) {
      const windowMs = bucket === "ip" ? DEMO_LIMITS.ipWindowMs : DEMO_LIMITS.phoneWindowMs;
      return fixedRetryAfter(now, windowMs);
    },
    reset() {},
  };
}
