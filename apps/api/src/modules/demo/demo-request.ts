import { createHash } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { isPublicDemoPath, requestPath } from "../desk/desk.guard";

export const AGENT_BANDS = ["1-10", "11-30", "31-75", "76+"] as const;
export type AgentBand = (typeof AGENT_BANDS)[number];

export const UTM_KEYS = ["source", "medium", "campaign", "term", "content"] as const;

export const DEMO_LIMITS = {
  bodyBytes: 8 * 1024,
  nameMin: 2,
  nameMax: 80,
  brokerageMin: 2,
  brokerageMax: 120,
  leadVolumeMax: 40,
  pagePathMax: 200,
  utmValueMax: 100,
  userAgentMax: 200,
  ipRequests: 5,
  ipWindowMs: 10 * 60 * 1000,
  phoneRequests: 5,
  phoneWindowMs: 10 * 60 * 1000,
  ipHourlyRows: 10,
  ipHourMs: 60 * 60 * 1000,
  dedupeMs: 24 * 60 * 60 * 1000,
  minElapsedMs: 3_000,
} as const;

export type FieldError = "required" | "invalid" | "too_long";
export type DemoErrors = Partial<Record<string, FieldError>>;

export interface NormalizedDemoRequest {
  name: string;
  brokerage: string;
  whatsapp: string;
  agents: AgentBand;
  leadVolume: string | null;
  locale: "en" | "ar";
  pagePath: string | null;
  utm: Record<string, string> | null;
}

export interface DemoRequestCreateData {
  name: string;
  brokerage: string;
  whatsapp: string;
  agents: string;
  leadVolume?: string;
  locale: string;
  source: string;
  pagePath?: string;
  utm?: Record<string, string>;
  ipHash: string;
  userAgent?: string;
  status: string;
}

export interface DemoRequestStore {
  demoRequest: {
    count(args: { where: { ipHash: string; createdAt: { gte: Date } } }): Promise<number>;
    findFirst(args: {
      where: { whatsapp: string; createdAt: { gte: Date } };
      select: { id: true };
    }): Promise<{ id: string } | null>;
    create(args: { data: DemoRequestCreateData }): Promise<{ id: string }>;
  };
}

export interface DemoRequestHttp {
  body: unknown;
  rawBodyLength?: number;
  contentLength?: string | null;
  contentType?: string | null;
  origin?: string | null;
  userAgent?: string | null;
  realIp?: string | null;
  forwardedFor?: string | null;
  ip?: string | null;
}

export interface DemoRequestResult {
  status: number;
  body:
    | { ok: true; saved: true }
    | { ok: true; duplicate: true }
    | { ok: true; duplicate: false; saved: false }
    | { ok: false; errors?: DemoErrors; error?: string };
  headers: Record<string, string>;
  logMessage?: string;
}

export interface RateLimiter {
  allow(bucket: "ip" | "phone", key: string, now: number): boolean | Promise<boolean>;
  retryAfter?(bucket: "ip" | "phone", now: number): number;
  reset(): void;
}

export function createRateLimiter(): RateLimiter {
  const hits = new Map<string, number[]>();
  let lastBlocked: { bucket: "ip" | "phone"; key: string } | null = null;
  return {
    allow(bucket, key, now) {
      const rule =
        bucket === "ip"
          ? { limit: DEMO_LIMITS.ipRequests, windowMs: DEMO_LIMITS.ipWindowMs }
          : { limit: DEMO_LIMITS.phoneRequests, windowMs: DEMO_LIMITS.phoneWindowMs };
      const mapKey = `${bucket}:${key}`;
      const recent = (hits.get(mapKey) ?? []).filter((at) => now - at < rule.windowMs);
      recent.push(now);
      hits.set(mapKey, recent);
      const allowed = recent.length <= rule.limit;
      if (!allowed) lastBlocked = { bucket, key };
      return allowed;
    },
    retryAfter(bucket, now) {
      const windowMs = bucket === "ip" ? DEMO_LIMITS.ipWindowMs : DEMO_LIMITS.phoneWindowMs;
      const stamps =
        lastBlocked?.bucket === bucket ? (hits.get(`${bucket}:${lastBlocked.key}`) ?? []) : [];
      let oldest = now;
      for (const at of stamps) {
        if (now - at < windowMs && at < oldest) oldest = at;
      }
      return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    },
    reset() {
      hits.clear();
      lastBlocked = null;
    },
  };
}

export const demoRateLimiter = createRateLimiter();

export function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
}

export function hashIp(ip: string): string {
  return createHash("sha256").update(`sabbaq-demo:${ip}`).digest("hex").slice(0, 32);
}

export function clientIp(input: Pick<DemoRequestHttp, "realIp" | "forwardedFor" | "ip">): string {
  const real = firstHop(input.realIp);
  if (real) return real;
  const forwarded = firstHop(input.forwardedFor);
  if (forwarded) return forwarded;
  const ip = input.ip?.trim();
  return ip || "unknown";
}

function firstHop(value?: string | null): string {
  if (!value) return "";
  return value.split(",")[0]?.trim() ?? "";
}

export function bodyTooLarge(contentLength?: string | null, rawLength?: number): boolean {
  if (contentLength) {
    const header = Number(contentLength);
    if (Number.isFinite(header) && header > DEMO_LIMITS.bodyBytes) return true;
  }
  return rawLength !== undefined && rawLength > DEMO_LIMITS.bodyBytes;
}

export function isJsonContentType(value?: string | null): boolean {
  if (!value) return false;
  return value.split(";")[0]?.trim().toLowerCase() === "application/json";
}

export function parseSiteOrigins(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function originKey(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

/** Browser Origin that is allowed to read this response, or null when it is not. */
export function siteOriginAllowed(origin: string | undefined, siteOrigins = process.env.SITE_ORIGINS): string | null {
  if (!origin?.trim()) return null;
  const want = origin.trim();
  const allowed = parseSiteOrigins(siteOrigins);
  return allowed.some((entry) => originKey(entry) === originKey(want)) ? want : null;
}

export function corsHeaders(origin: string | null | undefined, siteOrigins = process.env.SITE_ORIGINS): Record<string, string> {
  const allow = siteOriginAllowed(origin ?? undefined, siteOrigins);
  if (!allow) return {};
  return {
    "Access-Control-Allow-Origin": allow,
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

export function demoRequestPath(req: { path?: string; url?: string; originalUrl?: string }): boolean {
  return isPublicDemoPath(requestPath(req.path || req.originalUrl || req.url || ""));
}

export function honeypotTripped(body: Record<string, unknown>): boolean {
  const website = body.website;
  if (website == null) return false;
  if (typeof website === "string") return website.trim().length > 0;
  return true;
}

export function parseStartedAt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const asNumber = Number(trimmed);
    return Number.isFinite(asNumber) ? asNumber : null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** True when the submission should be dropped. Missing or fresh startedAt counts. */
export function timeTrapTripped(startedAt: unknown, now: number): boolean {
  const start = parseStartedAt(startedAt);
  if (start === null) return true;
  return now - start < DEMO_LIMITS.minElapsedMs;
}

export function validateDemoRequest(body: Record<string, unknown>): { ok: true; value: NormalizedDemoRequest } | { ok: false; errors: DemoErrors } {
  const errors: DemoErrors = {};

  const name = boundedText(body.name, errors, "name", DEMO_LIMITS.nameMin, DEMO_LIMITS.nameMax);
  const brokerage = boundedText(body.brokerage, errors, "brokerage", DEMO_LIMITS.brokerageMin, DEMO_LIMITS.brokerageMax);
  const whatsapp = whatsappField(body.whatsapp, errors);
  const agents = agentsField(body.agents, errors);
  const leadVolume = optionalBounded(body.leadVolume, errors, "leadVolume", DEMO_LIMITS.leadVolumeMax);
  const locale = localeField(body.locale, errors);
  const pagePath = pagePathField(body.pagePath, errors);
  const utm = utmField(body.utm, errors);

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name: name as string,
      brokerage: brokerage as string,
      whatsapp: whatsapp as string,
      agents: agents as AgentBand,
      leadVolume: leadVolume ?? null,
      locale: locale as "en" | "ar",
      pagePath: pagePath ?? null,
      utm: utm ?? null,
    },
  };
}

function boundedText(value: unknown, errors: DemoErrors, field: string, min: number, max: number): string | undefined {
  if (value == null || value === "") {
    errors[field] = "required";
    return;
  }
  const text = cleanText(value);
  if (text === null) {
    errors[field] = "invalid";
    return;
  }
  if (!text) {
    errors[field] = "required";
    return;
  }
  if (text.length > max) {
    errors[field] = "too_long";
    return;
  }
  if (text.length < min) {
    errors[field] = "invalid";
    return;
  }
  return text;
}

function optionalBounded(value: unknown, errors: DemoErrors, field: string, max: number): string | null | undefined {
  if (value == null || value === "") return null;
  const text = cleanText(value);
  if (text === null) {
    errors[field] = "invalid";
    return;
  }
  if (!text) return null;
  if (text.length > max) {
    errors[field] = "too_long";
    return;
  }
  return text;
}

function whatsappField(value: unknown, errors: DemoErrors): string | undefined {
  if (value == null || value === "") {
    errors.whatsapp = "required";
    return;
  }
  const text = cleanText(value);
  if (!text) {
    errors.whatsapp = value == null ? "required" : "invalid";
    return;
  }
  const parsed = parsePhoneNumberFromString(text, "AE");
  if (!parsed?.isValid()) {
    errors.whatsapp = "invalid";
    return;
  }
  return parsed.number;
}

function agentsField(value: unknown, errors: DemoErrors): AgentBand | undefined {
  if (value == null || value === "") {
    errors.agents = "required";
    return;
  }
  const text = cleanText(value);
  if (!text || !AGENT_BANDS.includes(text as AgentBand)) {
    errors.agents = "invalid";
    return;
  }
  return text as AgentBand;
}

function localeField(value: unknown, errors: DemoErrors): "en" | "ar" | undefined {
  if (value == null || value === "") {
    errors.locale = "required";
    return;
  }
  const text = cleanText(value);
  if (text !== "en" && text !== "ar") {
    errors.locale = "invalid";
    return;
  }
  return text;
}

function pagePathField(value: unknown, errors: DemoErrors): string | null | undefined {
  if (value == null || value === "") return null;
  const text = cleanText(value);
  if (text === null) {
    errors.pagePath = "invalid";
    return;
  }
  if (!text) return null;
  if (text.length > DEMO_LIMITS.pagePathMax) {
    errors.pagePath = "too_long";
    return;
  }
  if (!text.startsWith("/")) {
    errors.pagePath = "invalid";
    return;
  }
  return text;
}

function utmField(value: unknown, errors: DemoErrors): Record<string, string> | null | undefined {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    errors.utm = "invalid";
    return;
  }
  const source = value as Record<string, unknown>;
  const utm: Record<string, string> = {};
  for (const key of Object.keys(source)) {
    if (!UTM_KEYS.includes(key as (typeof UTM_KEYS)[number])) {
      errors.utm = "invalid";
      return;
    }
    const raw = source[key];
    if (raw == null || raw === "") continue;
    const text = cleanText(raw);
    if (text === null) {
      errors.utm = "invalid";
      return;
    }
    if (!text) continue;
    if (text.length > DEMO_LIMITS.utmValueMax) {
      errors.utm = "too_long";
      return;
    }
    utm[key] = text;
  }
  return Object.keys(utm).length > 0 ? utm : null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function truncateUserAgent(value?: string | null): string | undefined {
  const text = value?.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  if (!text) return undefined;
  return text.slice(0, DEMO_LIMITS.userAgentMax);
}

export async function handleDemoRequest(
  store: DemoRequestStore,
  http: DemoRequestHttp,
  opts?: { now?: number; limiter?: RateLimiter; siteOrigins?: string },
): Promise<DemoRequestResult> {
  const now = opts?.now ?? Date.now();
  const limiter = opts?.limiter ?? demoRateLimiter;
  const siteOrigins = opts && "siteOrigins" in opts ? opts.siteOrigins : process.env.SITE_ORIGINS;
  const headers = corsHeaders(http.origin, siteOrigins);
  const fail = (
    status: number,
    body: DemoRequestResult["body"],
    extra?: Record<string, string>,
  ): DemoRequestResult => ({ status, body, headers: extra ? { ...headers, ...extra } : headers });
  const retry = (bucket: "ip" | "phone", fallbackMs: number) => ({
    "Retry-After": String(limiter.retryAfter?.(bucket, now) ?? Math.max(1, Math.ceil(fallbackMs / 1000))),
  });

  if (http.origin?.trim() && !siteOriginAllowed(http.origin, siteOrigins)) {
    return { status: 403, body: { ok: false, error: "origin_not_allowed" }, headers: {} };
  }
  if (bodyTooLarge(http.contentLength, http.rawBodyLength)) {
    return fail(413, { ok: false });
  }
  if (!isJsonContentType(http.contentType) || !isPlainObject(http.body)) {
    return fail(400, { ok: false, errors: { body: "invalid" } });
  }

  const ip = clientIp(http);
  const ipHash = hashIp(ip);
  if (!(await limiter.allow("ip", ipHash, now))) {
    return fail(429, { ok: false, error: "rate_limited" }, retry("ip", DEMO_LIMITS.ipWindowMs));
  }

  const dropped = (reason: "honeypot" | "too_fast"): DemoRequestResult => ({
    status: 200,
    body: { ok: true, duplicate: false, saved: false },
    headers,
    logMessage: `demo-request dropped reason=${reason}`,
  });

  if (honeypotTripped(http.body)) return dropped("honeypot");

  const validated = validateDemoRequest(http.body);
  if (!validated.ok) return fail(400, { ok: false, errors: validated.errors });

  if (timeTrapTripped(http.body.startedAt, now)) return dropped("too_fast");

  if (!(await limiter.allow("phone", validated.value.whatsapp, now))) {
    return fail(429, { ok: false, error: "rate_limited" }, retry("phone", DEMO_LIMITS.phoneWindowMs));
  }

  try {
    const recentFromIp = await store.demoRequest.count({
      where: { ipHash, createdAt: { gte: new Date(now - DEMO_LIMITS.ipHourMs) } },
    });
    if (recentFromIp >= DEMO_LIMITS.ipHourlyRows) {
      return fail(429, { ok: false, error: "rate_limited" }, { "Retry-After": String(DEMO_LIMITS.ipHourMs / 1000) });
    }

    const duplicate = await store.demoRequest.findFirst({
      where: { whatsapp: validated.value.whatsapp, createdAt: { gte: new Date(now - DEMO_LIMITS.dedupeMs) } },
      select: { id: true },
    });
    if (duplicate) return fail(200, { ok: true, duplicate: true });

    const userAgent = truncateUserAgent(http.userAgent);
    const created = await store.demoRequest.create({
      data: {
        name: validated.value.name,
        brokerage: validated.value.brokerage,
        whatsapp: validated.value.whatsapp,
        agents: validated.value.agents,
        locale: validated.value.locale,
        source: "site",
        ipHash,
        status: "new",
        ...(validated.value.leadVolume ? { leadVolume: validated.value.leadVolume } : {}),
        ...(validated.value.pagePath ? { pagePath: validated.value.pagePath } : {}),
        ...(validated.value.utm ? { utm: validated.value.utm } : {}),
        ...(userAgent ? { userAgent } : {}),
      },
    });
    return {
      status: 201,
      body: { ok: true, saved: true },
      headers,
      logMessage: `demo-request id=${created.id} locale=${validated.value.locale} agents=${validated.value.agents}`,
    };
  } catch {
    return fail(500, { ok: false });
  }
}

function headerOrigin(req: Request): string | undefined {
  const value = req.headers.origin;
  return typeof value === "string" ? value : undefined;
}

/** Answers the demo-request preflight before the global CORS middleware reflects every origin. */
export function demoRequestCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!demoRequestPath(req) || req.method !== "OPTIONS") {
    next();
    return;
  }
  const allow = siteOriginAllowed(headerOrigin(req));
  res.setHeader("Vary", "Origin");
  if (allow) {
    res.setHeader("Access-Control-Allow-Origin", allow);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  res.status(204).end();
}

/** Drops a reflected Allow-Origin on this path when the browser origin is not in SITE_ORIGINS. */
export function demoRequestCorsOverride(req: Request, res: Response, next: NextFunction): void {
  if (!demoRequestPath(req)) {
    next();
    return;
  }
  const origin = headerOrigin(req);
  const allow = siteOriginAllowed(origin);
  if (origin && !allow) {
    res.removeHeader("Access-Control-Allow-Origin");
    res.removeHeader("Access-Control-Allow-Credentials");
  } else if (allow) {
    res.setHeader("Access-Control-Allow-Origin", allow);
    res.setHeader("Vary", "Origin");
  }
  next();
}
