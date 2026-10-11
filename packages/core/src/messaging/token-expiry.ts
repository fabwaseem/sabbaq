/**
 * Client business tokens from Embedded Signup last 60 days.
 *
 * Banowi exchanges the code and stores the token, and has no refresh. Meta
 * does not refresh these tokens. The desk records the expiry at exchange
 * time and asks the brokerage to run Embedded Signup again before it lapses.
 */

export const BUSINESS_TOKEN_TTL_MS = 60 * 24 * 60 * 60 * 1000;

/** Warn on the settings screen inside this window, and after expiry. */
export const TOKEN_WARN_WITHIN_MS = 14 * 24 * 60 * 60 * 1000;

export type TokenExpiryStatus = "missing" | "ok" | "expiring" | "expired";

export type TokenHealth = "ok" | "expiring" | "expired" | "invalid" | "missing";

export function tokenHealth(
  input: { connected: boolean; expiresAt?: Date | null; isValid?: boolean | null; checkedAt?: Date | null },
  now = new Date(),
): TokenHealth {
  if (!input.connected) return "missing";
  if (input.isValid === false) return "invalid";
  if (!input.expiresAt) return input.checkedAt ? "ok" : "ok";
  const dated = tokenExpiryStatus(input.expiresAt, now);
  if (dated === "missing") return "ok";
  return dated;
}

export function tokenExpiresAt(from = new Date()): Date {
  return new Date(from.getTime() + BUSINESS_TOKEN_TTL_MS);
}

export function tokenExpiryStatus(expiresAt: Date | null | undefined, now = new Date()): TokenExpiryStatus {
  if (!expiresAt) return "missing";
  const left = expiresAt.getTime() - now.getTime();
  if (left <= 0) return "expired";
  if (left <= TOKEN_WARN_WITHIN_MS) return "expiring";
  return "ok";
}

export function tokenDaysLeft(expiresAt: Date | null | undefined, now = new Date()): number | null {
  if (!expiresAt) return null;
  return Math.ceil((expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
}

/** Days before expiry when the owner is emailed. Descending. */
export const TOKEN_REMINDER_DAYS = [14, 7, 3] as const;
export type TokenReminderStage = (typeof TOKEN_REMINDER_DAYS)[number];

/**
 * The threshold to email now, or null. One mail per threshold per expiry: a stage already
 * sent (or a later, smaller one) is never sent again. A job that missed days sends only the
 * nearest threshold, not each one it skipped. Expired tokens fall under the 3-day stage.
 */
export function tokenReminderDue(daysLeft: number | null, lastStage: number | null | undefined): TokenReminderStage | null {
  if (daysLeft === null || !Number.isFinite(daysLeft)) return null;
  let due: TokenReminderStage | null = null;
  for (const stage of TOKEN_REMINDER_DAYS) if (daysLeft <= stage) due = stage;
  if (due === null) return null;
  if (lastStage != null && lastStage <= due) return null;
  return due;
}

/** A stage is stale once the token is back outside the first window (a reconnect landed). */
export function tokenReminderReset(daysLeft: number | null, lastStage: number | null | undefined): boolean {
  return lastStage != null && (daysLeft === null || daysLeft > TOKEN_REMINDER_DAYS[0]);
}
