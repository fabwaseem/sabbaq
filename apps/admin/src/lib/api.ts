import { env } from "./env";
import type { CreatedWorkspace, DemoItem, DemoList, GuaranteeReport, InviteResult, RefundRow, WebhookRow, WorkspaceRow } from "./types";

function originOf(name: string, raw: string | undefined): string {
  if (!raw) throw new Error(`${name} is not set`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} is invalid`);
  }
  if (url.username || url.password) throw new Error(`${name} must not include credentials`);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`${name} is invalid`);
  return url.origin;
}

function keyOf(name: string, raw: string | undefined): string {
  const key = raw?.trim() ?? "";
  if (key.length < 32) throw new Error(`${name} is not set`);
  return key;
}

/** Demo-request desk. DEMO_API_URL wins; API_URL still works when the split vars are unset. */
export function demoApiOrigin(): string {
  return originOf("DEMO_API_URL", env("DEMO_API_URL")?.trim() || env("API_URL")?.trim());
}

/** SS-01 console on the product API. */
export function productApiOrigin(): string {
  return originOf("PRODUCT_API_URL", env("PRODUCT_API_URL")?.trim());
}

/** @deprecated Prefer demoApiOrigin. Kept so existing API_URL setups keep loading the demo desk. */
export function apiOrigin(): string {
  return demoApiOrigin();
}

export function demoAdminKey(): string {
  const dedicated = env("DEMO_ADMIN_API_KEY")?.trim();
  return keyOf(dedicated ? "DEMO_ADMIN_API_KEY" : "ADMIN_API_KEY", dedicated || env("ADMIN_API_KEY"));
}

export function productAdminKey(): string {
  return keyOf("PRODUCT_ADMIN_API_KEY", env("PRODUCT_ADMIN_API_KEY"));
}

/** @deprecated Prefer demoAdminKey. */
export function adminKey(): string {
  return demoAdminKey();
}

/** Headers the admin server sends. No Origin, cookie, or browser fetch metadata. */
export function adminRequestHeaders(key: string, actor?: string, clientIp?: string): Record<string, string> {
  const headers: Record<string, string> = {
    accept: "application/json",
    authorization: `Bearer ${key}`,
  };
  if (actor) headers["x-admin-actor"] = actor;
  const ip = clientIp?.trim() ?? "";
  if (ip && ip.length <= 64 && /^[0-9a-f.:]+$/i.test(ip)) headers["x-admin-client-ip"] = ip;
  return headers;
}

export class ConsoleError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ConsoleError";
  }
}

export interface Operator {
  email: string;
  ip?: string;
}

const FIELD_MESSAGES: Record<string, Record<string, string>> = {
  name: { required: "Enter the legal name", too_long: "Legal name is too long" },
  brandName: { too_long: "Brand name is too long" },
  slug: { required: "Enter a slug", invalid: "Use at least 2 letters or digits", too_long: "Slug is too long" },
  ownerEmail: { invalid: "Enter a valid email", taken: "That email already has a login" },
  email: { required: "Enter an email", invalid: "Enter a valid email" },
  workspaceId: { required: "Pick a workspace", invalid: "That workspace id is not valid" },
  id: { invalid: "That event id is not valid" },
  month: { required: "Pick a month", invalid: "Use YYYY-MM" },
  adjustmentId: { required: "Enter the Paddle adjustment id", invalid: "Paddle adjustment ids start with adj_" },
  medianMs: { invalid: "Enter the median in minutes, or leave it empty if unanswered" },
  actor: { required: "Sign-in required", invalid: "Sign-in required" },
};

export function fieldMessages(errors: unknown): Record<string, string> {
  if (!errors || typeof errors !== "object") return {};
  const out: Record<string, string> = {};
  for (const [field, code] of Object.entries(errors as Record<string, unknown>)) {
    if (typeof code !== "string") continue;
    out[field] = FIELD_MESSAGES[field]?.[code] ?? "Check this field";
  }
  return out;
}

/** Nest puts our `{ ok, errors }` body or a plain `message` on the error response. */
export function consoleFailure(status: number, body: unknown): ConsoleError {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const fields = fieldMessages(record.errors);
  const firstField = Object.values(fields)[0];
  if (status === 401) return new ConsoleError("Admin API key was rejected", status);
  if (status === 403) {
    return new ConsoleError(typeof record.message === "string" ? record.message : "Admin API refused the call", status);
  }
  if (status === 409) return new ConsoleError(typeof record.message === "string" ? record.message : "That already exists", status);
  if (status === 503) return new ConsoleError("That feature is not available on this API", status);
  if (firstField) return new ConsoleError(firstField, status, fields);
  if (typeof record.message === "string" && status >= 400 && status < 500) return new ConsoleError(record.message, status);
  if (status === 404) return new ConsoleError("Not found", status);
  return new ConsoleError("The API could not complete that", status);
}

async function consoleCall<T>(
  path: string,
  operator: Operator,
  init: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  const headers = adminRequestHeaders(productAdminKey(), operator.email, operator.ip);
  if (init.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(new URL(`/v1/admin/console/${path}`, `${productApiOrigin()}/`), {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const body = await readBody(res);
  if (!res.ok) throw consoleFailure(res.status, body);
  if (!body || typeof body !== "object") throw new ConsoleError("The API returned an empty response", res.status);
  return body as T;
}

export async function listWorkspaces(operator: Operator): Promise<WorkspaceRow[]> {
  const body = await consoleCall<{ workspaces?: unknown }>("workspaces", operator);
  if (!Array.isArray(body.workspaces)) throw new ConsoleError("Could not load workspaces", 500);
  return body.workspaces.filter(
    (row): row is WorkspaceRow => Boolean(row) && typeof (row as WorkspaceRow).id === "string" && typeof (row as WorkspaceRow).slug === "string",
  );
}

export async function createWorkspace(
  input: { name: string; brandName: string; slug: string; ownerEmail: string },
  operator: Operator,
): Promise<CreatedWorkspace> {
  return consoleCall<CreatedWorkspace>("workspaces", operator, { method: "POST", body: input });
}

export async function inviteOwner(input: { workspaceId: string; email: string }, operator: Operator): Promise<InviteResult> {
  const body = await consoleCall<{ invite?: InviteResult }>("invites", operator, { method: "POST", body: input });
  if (!body.invite) throw new ConsoleError("Could not send the invite", 500);
  return body.invite;
}

/** One-time link into the client app. It works once, within 2 minutes. */
export async function openWorkspace(workspaceId: string, operator: Operator): Promise<{ url: string; expiresAt: string }> {
  const body = await consoleCall<{ url?: unknown; expiresAt?: unknown }>("impersonate", operator, {
    method: "POST",
    body: { workspaceId },
  });
  if (typeof body.url !== "string" || !/^https?:\/\//.test(body.url)) throw new ConsoleError("Could not open that workspace", 500);
  return { url: body.url, expiresAt: typeof body.expiresAt === "string" ? body.expiresAt : "" };
}

export async function listWebhookEvents(operator: Operator): Promise<WebhookRow[]> {
  const body = await consoleCall<{ events?: unknown }>("webhook-events", operator);
  if (!Array.isArray(body.events)) throw new ConsoleError("Could not load webhook events", 500);
  return body.events.filter((row): row is WebhookRow => Boolean(row) && typeof (row as WebhookRow).id === "string");
}

export async function retryWebhookEvent(id: string, operator: Operator): Promise<{ id: string; status: string }> {
  return consoleCall<{ id: string; status: string }>(`webhook-events/${encodeURIComponent(id)}/retry`, operator, {
    method: "POST",
  });
}

export async function guaranteeReport(input: { workspaceId: string; month: string }, operator: Operator): Promise<GuaranteeReport> {
  const query = new URLSearchParams({ workspaceId: input.workspaceId, month: input.month });
  const body = await consoleCall<{ report?: GuaranteeReport }>(`guarantee?${query.toString()}`, operator);
  if (!body.report || typeof body.report.verdict !== "string") throw new ConsoleError("Could not load the guarantee report", 500);
  return body.report;
}

export async function listRefunds(operator: Operator): Promise<RefundRow[]> {
  const body = await consoleCall<{ refunds?: unknown }>("refunds", operator);
  if (!Array.isArray(body.refunds)) throw new ConsoleError("Could not load refunds", 500);
  return body.refunds.filter((row): row is RefundRow => Boolean(row) && typeof (row as RefundRow).id === "string");
}

export async function recordRefund(
  input: { workspaceId: string; month: string; medianMs: number | null; adjustmentId: string },
  operator: Operator,
): Promise<RefundRow> {
  const body = await consoleCall<{ refund?: RefundRow }>("refunds", operator, { method: "POST", body: input });
  if (!body.refund) throw new ConsoleError("Could not record the refund", 500);
  return body.refund;
}

function deskUrl(id?: string): URL {
  const path = id ? `/v1/admin/demo-desk/${encodeURIComponent(id)}` : "/v1/admin/demo-desk";
  return new URL(path, `${demoApiOrigin()}/`);
}

function failureMessage(status: number, action: "load" | "save"): string {
  if (status === 401) return "Admin API key was rejected";
  if (status === 403) return "Admin API refused the call";
  if (status === 404) return "That request no longer exists";
  if (status === 400) return action === "save" ? "Check the status and notes" : "That filter is not valid";
  return action === "save" ? "Could not save this request" : "Could not load demo requests";
}

async function readBody(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function isItem(value: unknown): value is DemoItem {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<DemoItem>;
  return typeof row.id === "string" && typeof row.name === "string" && typeof row.whatsapp === "string";
}

export async function listDemoDesk(query: { status?: string; q?: string; page?: string }): Promise<DemoList> {
  const url = deskUrl();
  if (query.status) url.searchParams.set("status", query.status);
  if (query.q) url.searchParams.set("q", query.q);
  if (query.page) url.searchParams.set("page", query.page);
  const res = await fetch(url, {
    headers: adminRequestHeaders(demoAdminKey()),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  const body = await readBody(res);
  if (!res.ok) throw new Error(failureMessage(res.status, "load"));
  if (!body || typeof body !== "object" || !Array.isArray((body as { items?: unknown }).items)) {
    throw new Error("Could not load demo requests");
  }
  const parsed = body as DemoList;
  return {
    items: parsed.items.filter(isItem),
    page: parsed.page,
    pageSize: parsed.pageSize,
    total: parsed.total,
    newCount: parsed.newCount,
  };
}

export async function updateDemoRequest(
  id: string,
  patch: { status: string; notes: string },
  actor: string,
): Promise<DemoItem> {
  const res = await fetch(deskUrl(id), {
    method: "PATCH",
    headers: { ...adminRequestHeaders(demoAdminKey(), actor), "content-type": "application/json" },
    body: JSON.stringify({ status: patch.status, notes: patch.notes }),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  const body = await readBody(res);
  if (!res.ok) throw new Error(failureMessage(res.status, "save"));
  const item = body && typeof body === "object" ? (body as { item?: unknown }).item : null;
  if (!isItem(item)) throw new Error("Could not save this request");
  return item;
}
