import type { Locale } from "./config";

export const TEAM_SIZES = ["1-10", "11-30", "31-75", "76+"] as const;
export const LEAD_VOLUMES = ["<300", "300-800", "800-2000", "2000+", "unsure"] as const;

export type TeamSize = (typeof TEAM_SIZES)[number];
export type LeadVolume = (typeof LEAD_VOLUMES)[number];

export function clean(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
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

export function teamSizeFromAgents(raw: string): TeamSize {
  const agents = Number(raw);
  if (!Number.isFinite(agents)) return "1-10";
  if (agents > 75) return "76+";
  if (agents > 30) return "31-75";
  if (agents > 10) return "11-30";
  return "1-10";
}

export function buildPayload(input: {
  name: string;
  brokerage: string;
  phoneE164: string;
  teamSize: TeamSize;
  leadVolume?: string;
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

/** A demo request succeeded only when the API created it: HTTP 201. */
export function demoRequestAccepted(status: number): boolean {
  return status === 201;
}
