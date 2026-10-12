import { headerValue, type DemoDeskErrors } from "./admin-demo";
import { cleanIp } from "../common/audit";

export const CONSOLE_LIMITS = {
  nameMax: 120,
  slugMin: 2,
  slugMax: 48,
  emailMax: 200,
} as const;

export interface CreateWorkspaceBody {
  name: string;
  brandName: string;
  slug: string;
  ownerEmail: string | null;
}

export interface InviteBody {
  workspaceId: string;
  email: string;
}

type Parsed<T> = { ok: true; value: T } | { ok: false; errors: DemoDeskErrors };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanLine(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001F\u007F]/g, "").trim() : "";
}

/** Same normalisation as DeskService.createWorkspace, so the length check matches what is stored. */
export function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function isEmail(value: string): boolean {
  return value.length <= CONSOLE_LIMITS.emailMax && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** Workspace ids are cuids. The seed row is `demo`. */
export function isWorkspaceId(value: string): boolean {
  return /^[a-z0-9_-]{1,64}$/i.test(value);
}

export function isWebhookEventId(value: string): boolean {
  return /^[a-z0-9]{8,40}$/i.test(value);
}

export function parseCreateWorkspace(body: unknown): Parsed<CreateWorkspaceBody> {
  if (!isPlainObject(body)) return { ok: false, errors: { body: "invalid" } };
  const errors: DemoDeskErrors = {};
  const name = cleanLine(body.name);
  if (!name) errors.name = "required";
  else if (name.length > CONSOLE_LIMITS.nameMax) errors.name = "too_long";

  const brandRaw = cleanLine(body.brandName);
  if (brandRaw.length > CONSOLE_LIMITS.nameMax) errors.brandName = "too_long";

  const slug = normalizeSlug(cleanLine(body.slug));
  if (!slug) errors.slug = "required";
  else if (slug.length < CONSOLE_LIMITS.slugMin) errors.slug = "invalid";
  else if (slug.length > CONSOLE_LIMITS.slugMax) errors.slug = "too_long";

  const ownerRaw = cleanLine(body.ownerEmail).toLowerCase();
  if (ownerRaw && !isEmail(ownerRaw)) errors.ownerEmail = "invalid";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, brandName: brandRaw || name, slug, ownerEmail: ownerRaw || null } };
}

export function parseInvite(body: unknown): Parsed<InviteBody> {
  if (!isPlainObject(body)) return { ok: false, errors: { body: "invalid" } };
  const errors: DemoDeskErrors = {};
  const workspaceId = cleanLine(body.workspaceId);
  if (!workspaceId) errors.workspaceId = "required";
  else if (!isWorkspaceId(workspaceId)) errors.workspaceId = "invalid";
  const email = cleanLine(body.email).toLowerCase();
  if (!email) errors.email = "required";
  else if (!isEmail(email)) errors.email = "invalid";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { workspaceId, email } };
}

export function parseImpersonate(body: unknown): Parsed<string> {
  if (!isPlainObject(body)) return { ok: false, errors: { body: "invalid" } };
  const workspaceId = cleanLine(body.workspaceId);
  if (!workspaceId) return { ok: false, errors: { workspaceId: "required" } };
  if (!isWorkspaceId(workspaceId)) return { ok: false, errors: { workspaceId: "invalid" } };
  return { ok: true, value: workspaceId };
}

export interface GuaranteeQueryBody {
  workspaceId: string;
  month: string;
}

export interface RefundBody extends GuaranteeQueryBody {
  /** Strict median in ms. Null when the median lead was never answered. */
  medianMs: number | null;
  adjustmentId: string;
}

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MEDIAN_MAX_MS = 31 * 24 * 60 * 60 * 1000;

/** Paddle adjustment ids: `adj_` and a lowercase ULID-like tail. */
export function isAdjustmentId(value: string): boolean {
  return /^adj_[a-z0-9]{10,64}$/.test(value);
}

export function parseGuaranteeQuery(body: unknown): Parsed<GuaranteeQueryBody> {
  if (!isPlainObject(body)) return { ok: false, errors: { body: "invalid" } };
  const errors: DemoDeskErrors = {};
  const workspaceId = cleanLine(body.workspaceId);
  if (!workspaceId) errors.workspaceId = "required";
  else if (!isWorkspaceId(workspaceId)) errors.workspaceId = "invalid";
  const month = cleanLine(body.month);
  if (!month) errors.month = "required";
  else if (!MONTH_RE.test(month)) errors.month = "invalid";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { workspaceId, month } };
}

export function parseRefund(body: unknown): Parsed<RefundBody> {
  const base = parseGuaranteeQuery(body);
  const errors: DemoDeskErrors = base.ok ? {} : { ...base.errors };
  if (!isPlainObject(body)) return { ok: false, errors: { body: "invalid" } };
  const adjustmentId = cleanLine(body.adjustmentId).toLowerCase();
  if (!adjustmentId) errors.adjustmentId = "required";
  else if (!isAdjustmentId(adjustmentId)) errors.adjustmentId = "invalid";
  let medianMs: number | null = null;
  if (body.medianMs !== null && body.medianMs !== undefined && body.medianMs !== "") {
    const value = typeof body.medianMs === "string" ? Number(body.medianMs) : body.medianMs;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MEDIAN_MAX_MS) errors.medianMs = "invalid";
    else medianMs = value;
  }
  if (!base.ok || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { ...base.value, medianMs, adjustmentId } };
}

/** The admin server forwards the operator's CF-Connecting-IP. Falls back to the socket address. */
export function operatorIp(req: {
  ip?: string;
  header?: (name: string) => string | undefined;
  headers?: Record<string, string | string[] | undefined>;
}): string | null {
  return cleanIp(headerValue(req, "x-admin-client-ip")) ?? cleanIp(req.ip);
}
