import { env } from "./env";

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

/** Product API. API_URL is the base; PRODUCT_API_URL still works for an older setup. */
export function productApiOrigin(): string {
  const dedicated = env("API_URL")?.trim();
  return originOf(dedicated ? "API_URL" : "PRODUCT_API_URL", dedicated || env("PRODUCT_API_URL")?.trim());
}

export function productAdminKey(): string {
  return keyOf("ADMIN_API_KEY", env("ADMIN_API_KEY"));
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
