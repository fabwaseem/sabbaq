export interface SignupStatus {
  open: boolean;
  bookingUrl: string | null;
}

export function parseSignupStatus(body: unknown): SignupStatus {
  const row = body && typeof body === "object" ? (body as { open?: unknown; bookingUrl?: unknown }) : {};
  const booking = typeof row.bookingUrl === "string" ? row.bookingUrl.trim() : "";
  return {
    open: row.open === true,
    bookingUrl: booking.startsWith("https://") ? booking : null,
  };
}

/** The same https booking link the marketing site uses, when this app has it. */
export function localBookingUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = (env.NEXT_PUBLIC_BOOKING_URL || env.NEXT_PUBLIC_CALENDAR_URL || "").trim();
  if (!raw.startsWith("https://")) return null;
  try {
    return new URL(raw).toString();
  } catch {
    return null;
  }
}

/**
 * Hide the form when the API says signup is closed, when production has no Turnstile site key,
 * or when production cannot reach the status endpoint.
 */
export function signupFormOpen(status: SignupStatus | null, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === "production" && !(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim()) return false;
  if (!status) return env.NODE_ENV !== "production";
  return status.open;
}

export function signupBookingUrl(status: SignupStatus | null, local: string | null): string | null {
  return status?.bookingUrl || local;
}
