export const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 14;

export interface MemberClaims {
  workspaceId: string;
  role: string;
  email: string;
  superadmin: false;
  sessionVersion: number;
  membershipId?: string;
}

/**
 * Claims the API returns after verify or workspace create. Never a superadmin:
 * those routes cannot mint one, so a body that says otherwise is refused.
 */
export function memberClaims(body: unknown): MemberClaims | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const row = body as Record<string, unknown>;
  if (row.superadmin !== false) return null;
  if (typeof row.email !== "string" || !row.email.includes("@")) return null;
  if (typeof row.workspaceId !== "string" || typeof row.role !== "string") return null;
  if (typeof row.sessionVersion !== "number" || !Number.isInteger(row.sessionVersion)) return null;
  const membershipId = typeof row.membershipId === "string" && row.membershipId ? row.membershipId : undefined;
  return {
    workspaceId: row.workspaceId,
    role: row.role,
    email: row.email,
    superadmin: false,
    sessionVersion: row.sessionVersion,
    ...(membershipId ? { membershipId } : {}),
  };
}

/** Where a fresh session goes: the desk, or create-workspace when it has none yet. */
export function landingFor(claims: { workspaceId: string }): "/" | "/welcome" {
  return claims.workspaceId.trim() ? "/" : "/welcome";
}

export type AuthErrorCode =
  | "invalid_email"
  | "weak_password"
  | "invalid_token"
  | "email_unverified"
  | "invalid_name"
  | "invalid_slug"
  | "slug_taken"
  | "terms_required"
  | "workspace_limit"
  | "captcha_failed"
  | "captcha_required"
  | "signup_unavailable"
  | "google_failed"
  | "google_password"
  | "google_state"
  | "google_unverified"
  | "rate_limited"
  | "generic";

const CODES = new Set<AuthErrorCode>([
  "invalid_email",
  "weak_password",
  "invalid_token",
  "email_unverified",
  "invalid_name",
  "invalid_slug",
  "slug_taken",
  "terms_required",
  "workspace_limit",
  "captcha_failed",
  "captcha_required",
  "signup_unavailable",
  "google_failed",
  "google_password",
  "google_state",
  "google_unverified",
  "rate_limited",
]);

/** Stable code from an API failure, so the page shows EN or AR without matching English text. */
export function authErrorCode(status: number, body: unknown): AuthErrorCode {
  if (status === 429) return "rate_limited";
  const raw = body && typeof body === "object" ? (body as { code?: unknown }).code : undefined;
  return typeof raw === "string" && CODES.has(raw as AuthErrorCode) ? (raw as AuthErrorCode) : "generic";
}

export type RoleLabelKey = "roleOwner" | "roleAdmin" | "roleAgent" | "roleSuperadmin";

/** The stored role `manager` is shown as Admin. Unknown roles read as the least access. */
export function roleLabelKey(role: string | undefined, superadmin = false): RoleLabelKey {
  if (superadmin) return "roleSuperadmin";
  if (role === "owner") return "roleOwner";
  if (role === "manager") return "roleAdmin";
  return "roleAgent";
}

/** Mirrors the API's slug rule so the preview matches what gets stored. */
export function slugPreview(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}

export function legalLinks(
  locale: "en" | "ar",
  env: { NEXT_PUBLIC_TERMS_URL?: string; NEXT_PUBLIC_PRIVACY_URL?: string; NEXT_PUBLIC_DPA_URL?: string } = {
    NEXT_PUBLIC_TERMS_URL: process.env.NEXT_PUBLIC_TERMS_URL,
    NEXT_PUBLIC_PRIVACY_URL: process.env.NEXT_PUBLIC_PRIVACY_URL,
    NEXT_PUBLIC_DPA_URL: process.env.NEXT_PUBLIC_DPA_URL,
  },
) {
  const site = `https://getsabbaq.com/${locale}`;
  return {
    terms: env.NEXT_PUBLIC_TERMS_URL?.trim() || `${site}/terms`,
    privacy: env.NEXT_PUBLIC_PRIVACY_URL?.trim() || `${site}/privacy`,
    dpa: env.NEXT_PUBLIC_DPA_URL?.trim() || `${site}/dpa`,
  };
}

/** Marketing links carry `?locale=en|ar`. Anything else is ignored. */
export function localeParam(value: string | null): "en" | "ar" | null {
  return value === "en" || value === "ar" ? value : null;
}

const LOCALE_LINK_PATHS = ["/signup", "/login", "/magic"];

/**
 * The marketing site links to `/signup?locale=ar`. Setting `sb-locale` before render gives the first
 * paint the right `dir`; the client-side switch alone would flash LTR first. Null when nothing changes.
 */
export function linkedLocale(pathname: string, search: string, current: string | undefined): "en" | "ar" | null {
  if (!LOCALE_LINK_PATHS.includes(pathname)) return null;
  const requested = localeParam(new URLSearchParams(search).get("locale"));
  if (!requested) return null;
  return requested === current ? null : requested;
}
