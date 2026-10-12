import { ServiceUnavailableException } from "@nestjs/common";
import { mailConfigured } from "../mail/mailer";

/** Production signup needs Resend and both Turnstile keys. Other environments stay open for local and tests. */
export interface SignupEnv {
  NODE_ENV?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  NEXT_PUBLIC_TURNSTILE_SITE_KEY?: string;
  BOOKING_URL?: string;
  NEXT_PUBLIC_BOOKING_URL?: string;
  NEXT_PUBLIC_CALENDAR_URL?: string;
}

export function signupOpen(env: SignupEnv = process.env, gate?: { open?: string | null }): boolean {
  if (gate?.open === "off") return false;
  if (env.NODE_ENV !== "production") return true;
  const secret = (env.TURNSTILE_SECRET_KEY ?? "").trim();
  const site = (env.TURNSTILE_SITE_KEY || env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();
  return mailConfigured(env) && Boolean(secret) && Boolean(site);
}

/** https only, same rule as the marketing site. http and junk stay unset. */
export function bookingUrl(env: SignupEnv = process.env): string | null {
  const raw = (env.BOOKING_URL || env.NEXT_PUBLIC_BOOKING_URL || env.NEXT_PUBLIC_CALENDAR_URL || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function readSignupStatus(env: SignupEnv = process.env, gate?: { open?: string | null }): { open: boolean; bookingUrl: string | null } {
  return { open: signupOpen(env, gate), bookingUrl: bookingUrl(env) };
}

export function signupUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: "signup_unavailable",
    message: "Self-serve signup opens soon",
  });
}
