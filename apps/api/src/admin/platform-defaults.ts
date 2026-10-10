import { createHash } from "crypto";
import { FOUNDING_TRIAL_DAYS, TRIAL_DAYS, disclosureIdentifiesAssistant } from "@sabbaq/core";

export const SETTING_KEYS = [
  "trial.days",
  "trial.founding_days",
  "sla.minutes",
  "quiet.start",
  "quiet.end",
  "disclosure.en",
  "disclosure.ar",
  "optout.keywords",
  "languages",
  "signup.open",
  "signup.captcha",
  "signup.allowlist",
  "signup.denylist",
] as const;

export type SettingKey = (typeof SETTING_KEYS)[number];

const HOURS = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function trialLengthDays(input: { founding: boolean; standard?: string | null; foundingDays?: string | null }): number {
  if (input.founding) return positiveInt(input.foundingDays, FOUNDING_TRIAL_DAYS, 90);
  return positiveInt(input.standard, TRIAL_DAYS, 90);
}

export function keywordList(value: string | null | undefined): string[] {
  return (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
}

export function workspaceInsertDefaults(saved: Record<string, string | undefined>): {
  languages: string[];
  businessHours: Record<string, { open: string; close: string } | null>;
  slaMinutes?: number;
} {
  const start = saved["quiet.start"] || "09:00";
  const end = saved["quiet.end"] || "18:00";
  const weekendEnd = saved["quiet.end"] ? end : "16:00";
  const weekendStart = saved["quiet.start"] ? start : "10:00";
  const languages = keywordList(saved.languages);
  const sla = saved["sla.minutes"];
  return {
    languages: languages.length > 0 ? languages : ["en", "ar"],
    businessHours: {
      sun: { open: start, close: end },
      mon: { open: start, close: end },
      tue: { open: start, close: end },
      wed: { open: start, close: end },
      thu: { open: start, close: end },
      fri: null,
      sat: { open: weekendStart, close: weekendEnd },
    },
    ...(sla ? { slaMinutes: Number(sla) } : {}),
  };
}

export function disclosureForWorkspace(column: string | null | undefined, fallback: string | undefined): string | null {
  const own = column?.trim();
  if (own) return own;
  const shared = fallback?.trim();
  return shared || null;
}

export function settingsAuditValue(value: string): string {
  if (value.length <= 200) return value;
  return createHash("sha256").update(value).digest("hex");
}

export function parseSettings(body: unknown): { ok: true; entries: Array<{ key: SettingKey; value: string }> } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "body" };
  const entries: Array<{ key: SettingKey; value: string }> = [];
  for (const [key, raw] of Object.entries(body)) {
    if (!(SETTING_KEYS as readonly string[]).includes(key)) return { ok: false, error: "key" };
    if (typeof raw !== "string") return { ok: false, error: "value" };
    const checked = checkSetting(key as SettingKey, raw.trim());
    if (!checked.ok) return checked;
    entries.push({ key: key as SettingKey, value: checked.value });
  }
  if (entries.length === 0) return { ok: false, error: "body" };
  return { ok: true, entries };
}

function checkSetting(key: SettingKey, value: string): { ok: true; value: string } | { ok: false; error: string } {
  if (key === "trial.days" || key === "trial.founding_days") {
    return positiveInt(value, 0, 90) > 0 ? { ok: true, value: String(positiveInt(value, 0, 90)) } : { ok: false, error: "days" };
  }
  if (key === "sla.minutes") {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 1440) return { ok: false, error: "sla" };
    return { ok: true, value: String(n) };
  }
  if (key === "quiet.start" || key === "quiet.end") {
    if (!HOURS.test(value)) return { ok: false, error: "hours" };
    return { ok: true, value };
  }
  if (key === "disclosure.en" || key === "disclosure.ar") {
    const language = key.endsWith(".ar") ? "ar" : "en";
    if (!disclosureIdentifiesAssistant(language, value)) return { ok: false, error: "disclosure" };
    return { ok: true, value };
  }
  if (key === "languages") {
    const list = keywordList(value);
    if (!list.includes("ar") || !list.includes("en")) return { ok: false, error: "languages" };
    return { ok: true, value: list.join(",") };
  }
  if (key === "signup.open" || key === "signup.captcha") {
    if (value !== "on" && value !== "off") return { ok: false, error: "signup" };
    return { ok: true, value };
  }
  return { ok: true, value: keywordList(value).join(",") };
}

function positiveInt(value: string | null | undefined, fallback: number, max: number): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) return fallback;
  return n;
}

type SettingRow = { key: string; value: string };

/**
 * Prisma's `findMany` is generic, so a callback typed as `(args: unknown) => ...`
 * is not a supertype of it. Callers pass `PrismaService` or a test stub.
 */
type SettingReader = {
  platformSetting?: {
    findMany?: (args: { where: { key: { in: readonly string[] } } }) => Promise<ReadonlyArray<SettingRow>>;
  };
};

export async function readSettingMap(prisma: object): Promise<Record<string, string>> {
  const findMany = (prisma as SettingReader).platformSetting?.findMany;
  if (typeof findMany !== "function") return {};
  try {
    const rows = await findMany({ where: { key: { in: [...SETTING_KEYS] } } });
    const out: Record<string, string> = {};
    for (const row of rows) out[row.key] = row.value;
    return out;
  } catch {
    return {};
  }
}
