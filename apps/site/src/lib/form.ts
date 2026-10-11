import type { Locale } from "./config";

/** Matches the API demo-request time trap. A real lead is created only after this. */
export const BOOK_MIN_FILL_MS = 3_000;

export const TEAM_SIZES = ["1-10", "11-30", "31-75", "76+"] as const;
export const LEAD_VOLUMES = ["<300", "300-800", "800-2000", "2000+", "unsure"] as const;

export type TeamSize = (typeof TEAM_SIZES)[number];
export type LeadVolume = (typeof LEAD_VOLUMES)[number];
export type FieldName = "name" | "brokerage" | "phone" | "team" | "leads";
export type ErrorCode = "e_name" | "e_name_short" | "e_brok" | "e_phone" | "e_phone_bad" | "e_team" | "e_long";

export function clean(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
}

export function validateName(value: string): ErrorCode | null {
  const v = clean(value);
  if (!v) return "e_name";
  if (v.length < 2) return "e_name_short";
  if (v.length > 80) return "e_long";
  return null;
}

export function validateBrokerage(value: string): ErrorCode | null {
  const v = clean(value);
  if (!v) return "e_brok";
  if (v.length < 2) return "e_name_short";
  if (v.length > 120) return "e_long";
  return null;
}

export function validateTeam(value: string): ErrorCode | null {
  if (!TEAM_SIZES.includes(value as TeamSize)) return "e_team";
  return null;
}

export function validateLeads(value: string): ErrorCode | null {
  if (!value) return null;
  if (!LEAD_VOLUMES.includes(value as LeadVolume)) return "e_long";
  return null;
}

const UTM = ["source", "medium", "campaign", "term", "content"] as const;

export function readUtm(search: string): Record<string, string> | undefined {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const utm: Record<string, string> = {};
  for (const key of UTM) {
    const value = query.get(`utm_${key}`);
    if (value) utm[key] = clean(value).slice(0, 100);
  }
  return Object.keys(utm).length ? utm : undefined;
}

export function buildPayload(input: {
  name: string;
  brokerage: string;
  phoneE164: string;
  teamSize: TeamSize;
  leadVolume?: LeadVolume;
  locale: Locale;
  honeypot: string;
  startedAt: number;
  pagePath: string;
  utm?: Record<string, string>;
  now?: number;
}) {
  const elapsedMs = Math.max(0, (input.now ?? Date.now()) - input.startedAt);
  const body: Record<string, unknown> = {
    name: input.name,
    brokerage: input.brokerage,
    whatsapp: input.phoneE164,
    phone: input.phoneE164,
    agents: input.teamSize,
    teamSize: input.teamSize,
    locale: input.locale,
    honeypot: input.honeypot,
    website: input.honeypot,
    startedAt: input.startedAt,
    elapsedMs,
    pagePath: input.pagePath,
  };
  if (input.leadVolume) body.leadVolume = input.leadVolume;
  if (input.utm) body.utm = input.utm;
  return body;
}

/** A saved lead (201) or a duplicate we already have (200). Honeypots and too-fast posts are not success. */
export function demoRequestAccepted(status: number, payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const body = payload as { ok?: boolean; saved?: boolean; duplicate?: boolean };
  if (body.ok !== true) return false;
  if (status === 201 && body.saved === true) return true;
  if (status === 200 && body.duplicate === true) return true;
  return false;
}

/** Analytics fire only when a new row was stored. */
export function demoRequestSaved(status: number, payload: unknown): boolean {
  if (status !== 201 || !payload || typeof payload !== "object") return false;
  return (payload as { saved?: boolean }).saved === true;
}

export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

export function escapeText(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);
}

export function firstName(name: string): string {
  return clean(name).split(/\s+/)[0] ?? "";
}
