import { createHash, timingSafeEqual } from "crypto";
import type { NextFunction, Request, Response } from "express";
import type { Prisma } from "../../generated/prisma/client";
import { isAdminKeyPath, requestPath } from "../desk/desk.guard";

export const DEMO_STATUSES = ["new", "contacted", "booked", "won", "lost"] as const;
export type DemoStatus = (typeof DEMO_STATUSES)[number];

export const ADMIN_LIMITS = {
  keyMin: 32,
  notesMax: 2000,
  queryMax: 80,
  actorMax: 200,
  pageSizeDefault: 25,
  pageSizeMax: 100,
} as const;

export const demoDeskSelect = {
  id: true,
  createdAt: true,
  name: true,
  brokerage: true,
  whatsapp: true,
  agents: true,
  leadVolume: true,
  locale: true,
  status: true,
  notes: true,
  statusUpdatedAt: true,
  updatedAt: true,
  updatedBy: true,
} as const;

export type DemoDeskRecord = {
  id: string;
  createdAt: Date;
  name: string;
  brokerage: string;
  whatsapp: string;
  agents: string;
  leadVolume: string | null;
  locale: string;
  status: string;
  notes: string | null;
  statusUpdatedAt: Date | null;
  updatedAt: Date;
  updatedBy: string | null;
};

export type DemoDeskItem = {
  id: string;
  createdAt: string;
  name: string;
  brokerage: string;
  whatsapp: string;
  agents: string;
  leadVolume: string | null;
  locale: string;
  status: string;
  notes: string | null;
  statusUpdatedAt: string | null;
  updatedAt: string;
  updatedBy: string | null;
};

export type FieldError = "required" | "invalid" | "too_long";
export type DemoDeskErrors = Partial<Record<string, FieldError>>;

export interface ListQuery {
  status?: DemoStatus;
  q?: string;
  page: number;
  pageSize: number;
}

export interface UpdatePatch {
  status?: DemoStatus;
  notes?: string;
}

export function toDemoDeskItem(row: DemoDeskRecord): DemoDeskItem {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    name: row.name,
    brokerage: row.brokerage,
    whatsapp: row.whatsapp,
    agents: row.agents,
    leadVolume: row.leadVolume,
    locale: row.locale,
    status: row.status,
    notes: row.notes,
    statusUpdatedAt: row.statusUpdatedAt ? row.statusUpdatedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

export function isDemoStatus(value: string): value is DemoStatus {
  return (DEMO_STATUSES as readonly string[]).includes(value);
}

export function isDemoDeskId(value: string): boolean {
  return /^[a-z0-9]{8,32}$/i.test(value);
}

/** Configured key, or null when missing or too short. Fail closed. */
export function configuredAdminKey(raw: string | undefined): string | null {
  const key = raw?.trim() ?? "";
  if (key.length < ADMIN_LIMITS.keyMin) return null;
  return key;
}

export function readBearer(value: string | undefined): string | null {
  if (!value) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(value.trim());
  if (!match?.[1] || /\s/.test(match[1])) return null;
  return match[1];
}

export function secretsEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

export function adminAuthorized(authorization: string | undefined, expected: string | undefined): boolean {
  const configured = configuredAdminKey(expected);
  const presented = readBearer(authorization);
  if (!configured || !presented) {
    secretsEqual(presented ?? "missing", "unconfigured-admin-key-padding!!");
    return false;
  }
  return secretsEqual(presented, configured);
}

/** Browsers send these. The admin server must not forward them. */
export function browserCall(origin: string | undefined, secFetchSite: string | undefined): boolean {
  return Boolean(origin?.trim() || secFetchSite?.trim());
}

export function headerValue(
  req: { header?: (name: string) => string | undefined; headers?: Record<string, string | string[] | undefined> },
  name: string,
): string | undefined {
  const fromFn = req.header?.(name);
  if (typeof fromFn === "string") return fromFn;
  const raw = req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

function cleanLine(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
}

export function cleanNotes(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\r\n/g, "\n").trim();
}

export function parseActor(value: unknown): { ok: true; email: string } | { ok: false; errors: DemoDeskErrors } {
  if (typeof value !== "string") return { ok: false, errors: { actor: "required" } };
  const email = cleanLine(value);
  if (!email) return { ok: false, errors: { actor: "required" } };
  if (email.length > ADMIN_LIMITS.actorMax) return { ok: false, errors: { actor: "too_long" } };
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return { ok: false, errors: { actor: "invalid" } };
  return { ok: true, email };
}

function parsePositiveInt(value: unknown, fallback: number, max: number, field: string, errors: DemoDeskErrors): number {
  if (value == null || value === "") return fallback;
  const text = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  if (!/^[1-9]\d*$/.test(text)) {
    errors[field] = "invalid";
    return fallback;
  }
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed > max) {
    errors[field] = "invalid";
    return fallback;
  }
  return parsed;
}

export function parseListQuery(input: {
  status?: unknown;
  q?: unknown;
  page?: unknown;
  pageSize?: unknown;
}): { ok: true; value: ListQuery } | { ok: false; errors: DemoDeskErrors } {
  const errors: DemoDeskErrors = {};
  let status: DemoStatus | undefined;
  if (input.status != null && input.status !== "") {
    const text = typeof input.status === "string" ? cleanLine(input.status) : "";
    if (!text || !isDemoStatus(text)) errors.status = "invalid";
    else status = text;
  }

  let q: string | undefined;
  if (input.q != null && input.q !== "") {
    if (typeof input.q !== "string") errors.q = "invalid";
    else {
      const text = cleanLine(input.q);
      if (text.length > ADMIN_LIMITS.queryMax) errors.q = "too_long";
      else if (text) q = text;
    }
  }

  const page = parsePositiveInt(input.page, 1, 10_000, "page", errors);
  const pageSize = parsePositiveInt(input.pageSize, ADMIN_LIMITS.pageSizeDefault, ADMIN_LIMITS.pageSizeMax, "pageSize", errors);

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { status, q, page, pageSize } };
}

export function phoneNeedles(q: string): string[] {
  const digits = q.replace(/\D/g, "");
  if (digits.length < 3) return [];
  const needles = new Set<string>();
  needles.add(digits);
  if (digits.startsWith("00") && digits.length > 4) needles.add(digits.slice(2));
  if (digits.startsWith("0") && !digits.startsWith("00")) needles.add(`971${digits.slice(1)}`);
  needles.delete(q);
  return [...needles];
}

export function demoDeskWhere(query: Pick<ListQuery, "status" | "q">): Prisma.DemoRequestWhereInput {
  const where: Prisma.DemoRequestWhereInput = {};
  if (query.status) where.status = query.status;
  if (query.q) {
    const or: Prisma.DemoRequestWhereInput[] = [
      { name: { contains: query.q, mode: "insensitive" } },
      { brokerage: { contains: query.q, mode: "insensitive" } },
      { whatsapp: { contains: query.q, mode: "insensitive" } },
    ];
    for (const needle of phoneNeedles(query.q)) or.push({ whatsapp: { contains: needle } });
    where.OR = or;
  }
  return where;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseUpdateBody(body: unknown): { ok: true; value: UpdatePatch } | { ok: false; errors: DemoDeskErrors } {
  if (!isPlainObject(body)) return { ok: false, errors: { body: "invalid" } };
  const errors: DemoDeskErrors = {};
  for (const key of Object.keys(body)) {
    if (key !== "status" && key !== "notes") errors[key] = "invalid";
  }
  if (Object.keys(body).length === 0) errors.body = "required";

  let status: DemoStatus | undefined;
  if ("status" in body) {
    if (typeof body.status !== "string" || !isDemoStatus(cleanLine(body.status))) errors.status = "invalid";
    else status = cleanLine(body.status) as DemoStatus;
  }

  let notes: string | undefined;
  if ("notes" in body) {
    if (typeof body.notes !== "string") errors.notes = "invalid";
    else {
      const cleaned = cleanNotes(body.notes);
      if (cleaned.length > ADMIN_LIMITS.notesMax) errors.notes = "too_long";
      else notes = cleaned;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { status, notes } };
}

export function updateData(patch: UpdatePatch, actor: string, now: Date): Prisma.DemoRequestUpdateInput {
  const data: Prisma.DemoRequestUpdateInput = { updatedBy: actor };
  if (patch.status) {
    data.status = patch.status;
    data.statusUpdatedAt = now;
  }
  if (patch.notes !== undefined) data.notes = patch.notes.length > 0 ? patch.notes : null;
  return data;
}

function requestPathOf(req: { path?: string; url?: string; originalUrl?: string }): string {
  return requestPath(req.path || req.originalUrl || req.url || "");
}

/** Preflight on admin-key routes is not answered with CORS headers. */
export function adminDemoCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!isAdminKeyPath(requestPathOf(req))) {
    next();
    return;
  }
  if (req.method === "OPTIONS") {
    res.status(404).end();
    return;
  }
  next();
}

/** Drops any reflected Allow-Origin the global CORS middleware added. */
export function adminDemoCorsOverride(req: Request, res: Response, next: NextFunction): void {
  if (isAdminKeyPath(requestPathOf(req))) {
    res.removeHeader("Access-Control-Allow-Origin");
    res.removeHeader("Access-Control-Allow-Credentials");
    res.removeHeader("Access-Control-Allow-Headers");
    res.removeHeader("Access-Control-Allow-Methods");
  }
  next();
}
