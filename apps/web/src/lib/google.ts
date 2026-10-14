import { productMode } from "@sabbaq/core";
import type { AuthErrorCode } from "./account";

export const GOOGLE_STATE_COOKIE = "awwal_google_state";
export const GOOGLE_TERMS_COOKIE = "awwal_google_terms";
export const GOOGLE_STATE_MAX_AGE_SEC = 10 * 60;
export const GOOGLE_COOKIE_PATH = "/auth/google";
export const SIGNUP_TERMS_VERSION = "1.0";

/** The button shows only when the product deployment has a Google client. */
export function googleEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return productMode(env) && Boolean(env.GOOGLE_CLIENT_ID?.trim());
}

/** Only Google's own consent page. Anything else from upstream is dropped. */
export function googleConsentUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "accounts.google.com" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function googleStateBlob(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("g1.") && value.length <= 2_048 ? value : null;
}

const LOGIN_ERRORS = new Set<AuthErrorCode>([
  "google_failed",
  "google_password",
  "google_state",
  "google_unverified",
  "email_unverified",
  "invalid_token",
  "captcha_failed",
  "rate_limited",
]);

/** Where a failed callback lands. Unknown codes collapse to the generic Google failure. */
export function googleErrorPath(status: number, body: unknown): string {
  if (status === 429) return "/login?error=rate_limited";
  const raw = body && typeof body === "object" ? (body as { code?: unknown }).code : undefined;
  if (raw === "terms_required") return "/signup?error=terms_required";
  if (raw === "signup_unavailable") return "/signup";
  return `/login?error=${loginErrorCode(typeof raw === "string" ? raw : null) ?? "google_failed"}`;
}

export function loginErrorCode(value: string | null | undefined): AuthErrorCode | null {
  return value && LOGIN_ERRORS.has(value as AuthErrorCode) ? (value as AuthErrorCode) : null;
}
