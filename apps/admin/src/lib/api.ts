import { env } from "./env";
import type { DemoItem, DemoList } from "./types";

export function apiOrigin(): string {
  const raw = env("API_URL")?.trim();
  if (!raw) throw new Error("API_URL is not set");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("API_URL is invalid");
  }
  if (url.username || url.password) throw new Error("API_URL must not include credentials");
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("API_URL is invalid");
  return url.origin;
}

export function adminKey(): string {
  const key = env("ADMIN_API_KEY")?.trim() ?? "";
  if (key.length < 32) throw new Error("ADMIN_API_KEY is not set");
  return key;
}

/** Headers the admin server sends. No Origin, cookie, or browser fetch metadata. */
export function adminRequestHeaders(key: string, actor?: string): Record<string, string> {
  const headers: Record<string, string> = {
    accept: "application/json",
    authorization: `Bearer ${key}`,
  };
  if (actor) headers["x-admin-actor"] = actor;
  return headers;
}

function deskUrl(id?: string): URL {
  const path = id ? `/v1/admin/demo-desk/${encodeURIComponent(id)}` : "/v1/admin/demo-desk";
  return new URL(path, `${apiOrigin()}/`);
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
    headers: adminRequestHeaders(adminKey()),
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
    headers: { ...adminRequestHeaders(adminKey(), actor), "content-type": "application/json" },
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
