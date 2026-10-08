import { HttpException } from "@nestjs/common";

export interface LoginLimitOptions {
  windowMs: number;
  ipMax: number;
  emailMax: number;
}

const DEFAULTS: LoginLimitOptions = {
  windowMs: 15 * 60 * 1000,
  ipMax: 30,
  emailMax: 8,
};

/** Failed sign-in attempts, counted per IP and per email in one process. */
export class LoginRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly options: LoginLimitOptions = DEFAULTS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  assertWithin(ip: string, email: string): void {
    const at = this.now();
    if (this.count(`ip:${ip}`, at) >= this.options.ipMax || this.count(`email:${this.emailKey(email)}`, at) >= this.options.emailMax) {
      throw new HttpException({ message: "Too many sign-in attempts. Try again shortly." }, 429);
    }
  }

  record(ip: string, email: string): void {
    const at = this.now();
    this.push(`ip:${ip}`, at);
    const key = this.emailKey(email);
    if (key) this.push(`email:${key}`, at);
  }

  private emailKey(email: string): string {
    return email.trim().toLowerCase();
  }

  private count(key: string, at: number): number {
    const rows = this.hits.get(key);
    if (!rows) return 0;
    const fresh = rows.filter((stamp) => at - stamp < this.options.windowMs);
    this.hits.set(key, fresh);
    return fresh.length;
  }

  private push(key: string, at: number): void {
    const rows = this.hits.get(key) ?? [];
    rows.push(at);
    this.hits.set(key, rows);
  }
}

export function clientIp(forwarded: string | undefined, fallback?: string): string {
  const hop = forwarded?.split(",")[0]?.trim();
  if (hop) return hop;
  return fallback?.trim() || "unknown";
}
