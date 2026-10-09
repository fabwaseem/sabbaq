import { type RateWindowStore, SlidingWindowStore, TooManyRequestsException } from "./rate-limit";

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

/** Failed sign-in attempts, per IP and per email. Successful sign-ins are not counted. */
export class LoginRateLimiter {
  private readonly store: RateWindowStore;

  constructor(
    private readonly options: LoginLimitOptions = DEFAULTS,
    private readonly now: () => number = () => Date.now(),
    store?: RateWindowStore,
  ) {
    this.store = store ?? new SlidingWindowStore();
  }

  async assertWithin(ip: string, email: string): Promise<void> {
    const at = this.now();
    const ipKey = `login:ip:${ip}`;
    const emailKey = `login:email:${this.emailKey(email)}`;
    let ipCount = 0;
    let emailCount = 0;
    try {
      ipCount = await this.store.count(ipKey, at, this.options.windowMs);
      emailCount = await this.store.count(emailKey, at, this.options.windowMs);
    } catch {
      return;
    }
    if (ipCount >= this.options.ipMax || emailCount >= this.options.emailMax) {
      let retryAfterSeconds = Math.max(1, Math.ceil(this.options.windowMs / 1000));
      try {
        retryAfterSeconds = await this.store.retryAfter(at, this.options.windowMs, [
          ...(ipCount >= this.options.ipMax ? [ipKey] : []),
          ...(emailCount >= this.options.emailMax ? [emailKey] : []),
        ]);
      } catch {
        // The window length is a safe Retry-After when the store cannot say more.
      }
      throw new TooManyRequestsException(
        "Too many sign-in attempts. Try again shortly.",
        Math.max(1, retryAfterSeconds),
      );
    }
  }

  async record(ip: string, email: string): Promise<void> {
    const at = this.now();
    try {
      await this.store.add(`login:ip:${ip}`, at, this.options.windowMs);
      const key = this.emailKey(email);
      if (key) await this.store.add(`login:email:${key}`, at, this.options.windowMs);
    } catch {
      // A missed failure count is safer than failing the response.
    }
  }

  private emailKey(email: string): string {
    return email.trim().toLowerCase();
  }
}

export function clientIp(forwarded: string | undefined, fallback?: string): string {
  const hop = forwarded?.split(",")[0]?.trim();
  if (hop) return hop;
  return fallback?.trim() || "unknown";
}
