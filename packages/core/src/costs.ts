/** Gemini list prices cited in the Oct 2026 budget (USD per 1M tokens, through 31 Dec 2026). */
export const MODEL_RATES = {
  reply: { inputPerMillion: 0.75, outputPerMillion: 3.75 },
  extract: { inputPerMillion: 0.3, outputPerMillion: 2.5 },
  transcribePerMinute: 0.005,
} as const;

/** Meta service-message USD rates by recipient calling code, effective 1 Oct 2026. */
const SERVICE_USD: Array<{ prefix: string; usd: number }> = [
  { prefix: "971", usd: 0.0157 },
  { prefix: "966", usd: 0.0107 },
  { prefix: "91", usd: 0.0014 },
  { prefix: "92", usd: 0.015 },
  { prefix: "20", usd: 0.0036 },
  { prefix: "44", usd: 0.022 },
  { prefix: "49", usd: 0.055 },
  { prefix: "7", usd: 0.04 },
  { prefix: "1", usd: 0.0034 },
];

export const AED_PER_USD = 3.6725;

export function llmCostUsd(
  lane: "reply" | "extract",
  inputTokens: number,
  outputTokens: number,
): number {
  const rate = MODEL_RATES[lane];
  return (
    (inputTokens / 1_000_000) * rate.inputPerMillion +
    (outputTokens / 1_000_000) * rate.outputPerMillion
  );
}

/** gpt-4.1-mini standard rates, USD per 1M tokens. */
export const OPENAI_RATES = {
  inputPerMillion: 0.4,
  outputPerMillion: 1.6,
} as const;

export function openaiCostUsd(inputTokens: number, outputTokens: number): number {
  return (
    (inputTokens / 1_000_000) * OPENAI_RATES.inputPerMillion +
    (outputTokens / 1_000_000) * OPENAI_RATES.outputPerMillion
  );
}

export function transcribeCostUsd(audioSeconds: number): number {
  return (audioSeconds / 60) * MODEL_RATES.transcribePerMinute;
}

export function whatsAppServiceUsd(phone: string): number {
  const digits = phone.replace(/\D/g, "");
  const match = SERVICE_USD.find((row) => digits.startsWith(row.prefix));
  return match?.usd ?? 0.0157;
}

/** UAE category rates, USD. Utility and authentication match service. Marketing is separate. */
const UAE_CATEGORY_USD: Record<string, number> = {
  service: 0.0157,
  utility: 0.0157,
  authentication: 0.0157,
  auth: 0.0157,
  marketing: 0.0576,
};

export function whatsAppCategoryUsd(phone: string, category: string | null): number {
  const digits = phone.replace(/\D/g, "");
  const key = (category ?? "service").toLowerCase();
  if (digits.startsWith("971") && key in UAE_CATEGORY_USD) return UAE_CATEGORY_USD[key];
  const service = whatsAppServiceUsd(phone);
  if (key === "marketing") return service * (0.0576 / 0.0157);
  return service;
}

export const FREE_SERVICE_MESSAGES = 1000;

export interface LedgerRow {
  kind: string;
  category: string | null;
  billable: boolean | null;
  estimated: boolean;
  usd: number;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  audioSeconds: number;
  phoneNumberId: string | null;
  /** Null for workspace-level work such as knowledge embeddings. */
  conversationId: string | null;
  createdAt: Date;
}

export interface MonthlyLedger {
  byCategory: Record<string, { count: number; usd: number }>;
  freeServiceMessages: number;
  metaGrossUsd: number;
  metaUsd: number;
  metaAed: number;
  estimatedUsd: number;
  llm: {
    byModel: Array<{ model: string; inputTokens: number; outputTokens: number; usd: number }>;
    inputTokens: number;
    outputTokens: number;
    usd: number;
  };
  transcribeSeconds: number;
  transcribeUsd: number;
  conversations: number;
  costPerLeadUsd: number;
  costPerLeadAed: number;
  llmMonthlyCapUsd: number | null;
}

/** First 1,000 billable service messages per business phone number in the set are free. */
export function monthlyLedger(rows: LedgerRow[], capUsd: number | null): MonthlyLedger {
  const meta = rows.filter((row) => row.kind === "whatsapp" && !row.estimated);
  const waived = new Set<LedgerRow>();
  const byPhone = new Map<string, LedgerRow[]>();
  for (const row of meta) {
    const category = (row.category ?? "service").toLowerCase();
    if (category !== "service" || row.billable === false) continue;
    const key = row.phoneNumberId ?? "";
    byPhone.set(key, [...(byPhone.get(key) ?? []), row]);
  }
  for (const list of byPhone.values()) {
    const sorted = [...list].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    for (const row of sorted.slice(0, FREE_SERVICE_MESSAGES)) waived.add(row);
  }
  const byCategory: Record<string, { count: number; usd: number }> = {};
  let metaGrossUsd = 0;
  let metaUsd = 0;
  for (const row of meta) {
    const category = (row.category ?? "service").toLowerCase();
    const bucket = byCategory[category] ?? { count: 0, usd: 0 };
    const charge = waived.has(row) ? 0 : row.usd;
    bucket.count += 1;
    bucket.usd += charge;
    byCategory[category] = bucket;
    metaGrossUsd += row.usd;
    metaUsd += charge;
  }
  const byModel = new Map<string, { model: string; inputTokens: number; outputTokens: number; usd: number }>();
  let inputTokens = 0;
  let outputTokens = 0;
  let llmUsd = 0;
  for (const row of rows.filter((item) => item.kind === "llm")) {
    const model = row.model ?? "unknown";
    const current = byModel.get(model) ?? { model, inputTokens: 0, outputTokens: 0, usd: 0 };
    current.inputTokens += row.inputTokens;
    current.outputTokens += row.outputTokens;
    current.usd += row.usd;
    byModel.set(model, current);
    inputTokens += row.inputTokens;
    outputTokens += row.outputTokens;
    llmUsd += row.usd;
  }
  const transcribe = rows.filter((row) => row.kind === "transcribe");
  const transcribeSeconds = transcribe.reduce((sum, row) => sum + row.audioSeconds, 0);
  const transcribeUsd = transcribe.reduce((sum, row) => sum + row.usd, 0);
  const estimatedUsd = rows.filter((row) => row.kind === "whatsapp" && row.estimated).reduce((sum, row) => sum + row.usd, 0);
  const conversations = new Set(rows.filter((row) => !row.estimated && row.conversationId).map((row) => row.conversationId)).size;
  const total = metaUsd + llmUsd + transcribeUsd;
  const costPerLeadUsd = conversations ? total / conversations : 0;
  return {
    byCategory,
    freeServiceMessages: waived.size,
    metaGrossUsd,
    metaUsd,
    metaAed: usdToAed(metaUsd),
    estimatedUsd,
    llm: { byModel: [...byModel.values()], inputTokens, outputTokens, usd: llmUsd },
    transcribeSeconds,
    transcribeUsd,
    conversations,
    costPerLeadUsd,
    costPerLeadAed: usdToAed(costPerLeadUsd),
    llmMonthlyCapUsd: capUsd,
  };
}

export function usdToAed(usd: number): number {
  return usd * AED_PER_USD;
}

/** Inclusive start and exclusive end of a calendar month in the workspace timezone. */
export function monthBounds(label: string, timeZone: string): { start: Date; end: Date; label: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(label);
  if (!match) throw new Error("month must be YYYY-MM");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const start = zonedDate(year, month, 1, timeZone);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return { start, end: zonedDate(nextYear, nextMonth, 1, timeZone), label };
}

function zonedDate(year: number, month: number, day: number, timeZone: string): Date {
  const utc = Date.UTC(year, month - 1, day, 0, 0, 0);
  const corrected = new Date(utc - zoneOffset(new Date(utc), timeZone));
  return new Date(utc - zoneOffset(corrected, timeZone));
}

function zoneOffset(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(value("year"), value("month") - 1, value("day"), value("hour") % 24, value("minute"), value("second"));
  return asUtc - date.getTime();
}
