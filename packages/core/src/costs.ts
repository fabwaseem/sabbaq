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

export function usdToAed(usd: number): number {
  return usd * AED_PER_USD;
}
