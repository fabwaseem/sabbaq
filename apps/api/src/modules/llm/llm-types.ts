export type LlmOutcome =
  | "gemini_ok"
  | "gemini_timeout"
  | "gemini_http_error"
  | "gemini_rejected"
  | "openai_ok"
  | "openai_timeout"
  | "openai_http_error"
  | "openai_rejected";

export type LlmFailureReason = "timeout" | "429" | "5xx" | "safety-rejected";

export interface LlmUsage {
  model: string;
  lane: "reply" | "extract" | "transcribe";
  inputTokens: number;
  outputTokens: number;
  audioSeconds: number;
  usd: number;
  outcome: LlmOutcome;
}

export function llmOutcome(provider: "gemini" | "openai", kind: "ok" | "timeout" | "http_error" | "rejected"): LlmOutcome {
  if (kind === "ok") return provider === "gemini" ? "gemini_ok" : "openai_ok";
  if (kind === "timeout") return provider === "gemini" ? "gemini_timeout" : "openai_timeout";
  if (kind === "rejected") return provider === "gemini" ? "gemini_rejected" : "openai_rejected";
  return provider === "gemini" ? "gemini_http_error" : "openai_http_error";
}

/** One line: provider, model, reason, elapsed. No prompt, reply, or lead text. */
export function llmFailureLine(
  provider: "Gemini" | "OpenAI",
  model: string,
  reason: LlmFailureReason,
  elapsedMs: number,
): string {
  return `${provider} ${model} ${reason} ${Math.max(0, Math.round(elapsedMs))}ms`;
}
