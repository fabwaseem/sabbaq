import { BadRequestException } from "@nestjs/common";
import { CONSOLE_LIMITS, normalizeSlug } from "../admin/admin-console";

/** Bump when the terms or DPA text changes. The client never chooses what gets stored. */
export const TERMS_VERSION = "2026-10-09";
export const DPA_VERSION = "2026-10-09";
/** Version stored on the user when they accept the Terms and Privacy Policy at signup. */
export const USER_TERMS_VERSION = "1.0";

export const ACCOUNT_LIMITS = {
  passwordMin: 8,
  passwordMax: 200,
  emailMax: 200,
  /** Workspaces one person may own before billing exists. Paid ones will not count. */
  ownedWorkspaces: 3,
} as const;

export const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
export const MAGIC_TTL_MS = 15 * 60 * 1000;

export type AccountLocale = "en" | "ar";

/** Stable codes so the client picks the EN or AR string instead of matching English. */
export type AccountErrorCode =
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
  | "google_failed"
  | "google_password"
  | "google_state"
  | "google_unverified"
  | "invite_unverified"
  | "invite_unavailable"
  | "already_member";

export function accountError(code: AccountErrorCode, message: string): BadRequestException {
  return new BadRequestException({ message, code });
}

export function normalizeEmail(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

/** One `@`, a dot in the domain, no spaces. */
export function emailShapeOk(email: string): boolean {
  if (!email || email.length > ACCOUNT_LIMITS.emailMax) return false;
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@")) return false;
  const domain = email.slice(at + 1);
  if (/\s/.test(email)) return false;
  const dot = domain.indexOf(".");
  return dot > 0 && dot < domain.length - 1 && !domain.includes("..");
}

export function passwordOk(password: unknown): password is string {
  return (
    typeof password === "string" &&
    password.length >= ACCOUNT_LIMITS.passwordMin &&
    password.length <= ACCOUNT_LIMITS.passwordMax
  );
}

export function accountLocale(value: unknown): AccountLocale {
  return value === "ar" ? "ar" : "en";
}

export interface SignupInput {
  email: string;
  password: string;
  locale: AccountLocale;
}

export function parseSignup(body: unknown): SignupInput {
  const row = isRecord(body) ? body : {};
  const email = normalizeEmail(row.email);
  if (!emailShapeOk(email)) throw accountError("invalid_email", "Enter an email address");
  if (!passwordOk(row.password)) throw accountError("weak_password", "Use 8 to 200 characters");
  if (row.acceptTerms !== true) throw accountError("terms_required", "Accept the Terms and Privacy Policy to continue");
  return { email, password: row.password, locale: accountLocale(row.locale) };
}

export interface NewWorkspaceInput {
  name: string;
  brandName: string;
  slug: string;
  locale: AccountLocale;
}

export function parseNewWorkspace(body: unknown): NewWorkspaceInput {
  const row = isRecord(body) ? body : {};
  const name = cleanLine(row.name);
  if (!name || name.length > CONSOLE_LIMITS.nameMax) throw accountError("invalid_name", "Enter the brokerage name");
  const brand = cleanLine(row.brandName);
  if (brand.length > CONSOLE_LIMITS.nameMax) throw accountError("invalid_name", "The brand name is too long");
  const slug = normalizeSlug(cleanLine(row.slug) || name);
  if (slug.length < CONSOLE_LIMITS.slugMin || slug.length > CONSOLE_LIMITS.slugMax) {
    throw accountError("invalid_slug", "Use 2 to 48 letters, numbers, or hyphens");
  }
  if (row.acceptTerms !== true) throw accountError("terms_required", "Accept the terms and the DPA to continue");
  return { name, brandName: brand || name, slug, locale: accountLocale(row.locale) };
}

function cleanLine(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001F\u007F]/g, "").trim() : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
