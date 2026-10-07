import { Injectable, Logger } from "@nestjs/common";
import {
  llmCostUsd,
  replyIsSafe,
  transcribeCostUsd,
  type Listing,
  type Outbound,
  type Qualification,
} from "@awwal/core";
import { loadConfig } from "./config";

export interface LlmUsage {
  model: string;
  lane: "reply" | "extract" | "transcribe";
  inputTokens: number;
  outputTokens: number;
  audioSeconds: number;
  usd: number;
}

/** Consecutive Gemini failures before the breaker opens. */
export const GEMINI_CIRCUIT_FAILURES = 3;
/** How long the breaker stays open before one trial call. */
export const GEMINI_CIRCUIT_OPEN_MS = 60_000;
/**
 * Shared budget for every Gemini call on one inbound turn.
 * Extract is about 3s and a reply about 4s, but the sum has to stay
 * under the ~6s webhook-to-reply promise when both hang.
 */
export const GEMINI_TURN_BUDGET_MS = 5_400;
const MIN_FALLBACK_MS = 200;

type GeminiFailure = { ok: false; fast: boolean };
type GeminiSuccess = { ok: true; text: string; inputTokens: number; outputTokens: number };
type GeminiResult = GeminiFailure | GeminiSuccess;

export function clipGeminiTimeout(startedAt: number, capMs: number, now = Date.now()): number {
  if (capMs <= 0) return 0;
  const left = GEMINI_TURN_BUDGET_MS - (now - startedAt);
  return Math.max(0, Math.min(capMs, left));
}

@Injectable()
export class GeminiService {
  private readonly log = new Logger(GeminiService.name);
  private readonly config = loadConfig();
  private consecutiveFailures = 0;
  private circuit: "closed" | "open" | "half_open" = "closed";
  private openUntil = 0;
  private now = () => Date.now();

  get configured(): boolean {
    return Boolean(this.config.geminiApiKey);
  }

  get replyTimeoutMs(): number {
    return this.config.geminiReplyTimeoutMs;
  }

  get extractTimeoutMs(): number {
    return this.config.geminiExtractTimeoutMs;
  }

  /** Tests advance the breaker without waiting out the cooldown. */
  setClock(now: () => number) {
    this.now = now;
  }

  async extract(
    text: string,
    timeoutMs = this.config.geminiExtractTimeoutMs,
  ): Promise<{ patch: Partial<Qualification>; usage: LlmUsage | null }> {
    if (!this.configured || text.trim().length < 2) return { patch: {}, usage: null };
    if (this.breakerOpen() || timeoutMs <= 0) return { patch: {}, usage: null };
    const prompt = [
      "Extract only what the lead explicitly said about a property search.",
      "Return JSON with keys: intent (buy|rent|null), budgetMinAed (number|null), budgetMaxAed (number|null),",
      "area (JVC|Dubai Marina|Downtown|Business Bay|Dubai Hills|null), bedrooms (number|null, 0 for studio),",
      "timeline (this_month|1_3_months|3_6_months|browsing|null), financing (cash|mortgage|null), purpose (live|invest|null).",
      "Use null when the message does not say it. Do not guess. Message:",
      text,
    ].join("\n");
    const result = await this.generate(this.config.geminiExtractModel, [{ text: prompt }], true, timeoutMs);
    if (!result.ok) {
      this.noteFailure();
      return { patch: {}, usage: null };
    }
    this.noteSuccess();
    const usage = this.usage("extract", this.config.geminiExtractModel, result.inputTokens, result.outputTokens, 0);
    try {
      const parsed = JSON.parse(result.text) as Partial<Qualification>;
      return { patch: sanitizePatch(parsed), usage };
    } catch (error) {
      this.log.warn(`Extract JSON parse failed: ${String(error)}`);
      return { patch: {}, usage };
    }
  }

  async polish(
    outbound: Outbound,
    language: "en" | "ar",
    allowedAmounts: number[],
    timeoutMs = this.config.geminiReplyTimeoutMs,
  ): Promise<{ text: string; usage: LlmUsage | null }> {
    if (!this.configured) return { text: outbound.text, usage: null };
    if (this.breakerOpen() || timeoutMs <= 0) return { text: outbound.text, usage: null };
    const prompt = [
      language === "ar"
        ? "Rewrite the assistant message in Gulf-friendly Modern Standard Arabic. Keep it short and polite."
        : "Rewrite the assistant message in clear, concise English.",
      "Keep every number, listing reference, price, and name exactly as written.",
      "Do not add listings, discounts, legal advice, or mortgage advice.",
      "Do not say a viewing is confirmed unless the source text says it is confirmed.",
      "Return only the rewritten message.",
      outbound.text,
    ].join("\n\n");
    const deadline = this.now() + timeoutMs;
    const primary = await this.generate(
      this.config.geminiReplyModel,
      [{ text: prompt }],
      false,
      timeoutMs,
    );
    const chosen = primary.ok
      ? { result: primary, model: this.config.geminiReplyModel }
      : await this.fallbackReply(prompt, primary, deadline);
    if (!chosen) {
      this.noteFailure();
      return { text: outbound.text, usage: null };
    }
    this.noteSuccess();
    const { result, model } = chosen;
    if (!result.text.trim()) return { text: outbound.text, usage: null };
    const usage = this.usage("reply", model, result.inputTokens, result.outputTokens, 0);
    const safe = replyIsSafe(result.text, {
      allowedAmounts: allowedAmounts.filter((amount) => amount > 0),
      viewingConfirmed: /confirmed|تم تأكيد/i.test(outbound.text),
    });
    return { text: safe ? result.text.trim() : outbound.text, usage };
  }

  async transcribe(
    buffer: Buffer,
    mimeType: string,
    timeoutMs = this.config.geminiReplyTimeoutMs,
  ): Promise<{ text: string; usage: LlmUsage | null }> {
    if (!this.configured) return { text: "", usage: null };
    if (this.breakerOpen() || timeoutMs <= 0) return { text: "", usage: null };
    const result = await this.generate(
      this.config.geminiTranscribeModel,
      [
        { text: "Transcribe this voice note. The speaker may mix English and Gulf Arabic. Return only the words." },
        { inlineData: { mimeType: mimeType || "audio/ogg", data: buffer.toString("base64") } },
      ],
      false,
      timeoutMs,
    );
    if (!result.ok) {
      this.noteFailure();
      return { text: "", usage: null };
    }
    this.noteSuccess();
    const seconds = Math.max(5, Math.round(buffer.length / 4000));
    return {
      text: result.text.trim(),
      usage: this.usage("transcribe", this.config.geminiTranscribeModel, result.inputTokens, result.outputTokens, seconds),
    };
  }

  private async fallbackReply(
    prompt: string,
    primary: GeminiResult,
    deadline: number,
  ): Promise<{ result: GeminiSuccess; model: string } | null> {
    if (primary.ok) return { result: primary, model: this.config.geminiReplyModel };
    const model = this.config.geminiReplyFallbackModel;
    const remaining = deadline - this.now();
    if (!model || model === this.config.geminiReplyModel || !primary.fast || remaining < MIN_FALLBACK_MS) {
      return null;
    }
    const second = await this.generate(model, [{ text: prompt }], false, remaining);
    if (!second.ok) return null;
    return { result: second, model };
  }

  private usage(
    lane: LlmUsage["lane"],
    model: string,
    inputTokens: number,
    outputTokens: number,
    audioSeconds: number,
  ): LlmUsage {
    const usd =
      lane === "transcribe"
        ? transcribeCostUsd(audioSeconds) + llmCostUsd("extract", inputTokens, outputTokens)
        : llmCostUsd(lane === "reply" ? "reply" : "extract", inputTokens, outputTokens);
    return { lane, model, inputTokens, outputTokens, audioSeconds, usd };
  }

  private breakerOpen(): boolean {
    if (this.circuit !== "open") return false;
    if (this.now() >= this.openUntil) {
      this.circuit = "half_open";
      return false;
    }
    return true;
  }

  private noteFailure() {
    if (this.circuit === "half_open") {
      this.trip();
      return;
    }
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= GEMINI_CIRCUIT_FAILURES) this.trip();
  }

  private trip() {
    this.consecutiveFailures = 0;
    this.circuit = "open";
    this.openUntil = this.now() + GEMINI_CIRCUIT_OPEN_MS;
    this.log.warn(`Gemini circuit open for ${GEMINI_CIRCUIT_OPEN_MS / 1000}s`);
  }

  private noteSuccess() {
    const wasDown = this.circuit !== "closed";
    this.consecutiveFailures = 0;
    this.circuit = "closed";
    this.openUntil = 0;
    if (wasDown) this.log.log("Gemini circuit closed");
  }

  private async generate(
    model: string,
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>,
    json: boolean,
    timeoutMs: number,
  ): Promise<GeminiResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.config.geminiApiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: json
            ? { temperature: 0, responseMimeType: "application/json" }
            : { temperature: 0.4 },
        }),
      });
      if (!response.ok) {
        return { ok: false, fast: response.status === 429 || response.status === 503 };
      }
      const body = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      };
      const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
      return {
        ok: true,
        text,
        inputTokens: body.usageMetadata?.promptTokenCount ?? Math.ceil(JSON.stringify(parts).length / 4),
        outputTokens: body.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4),
      };
    } catch {
      return { ok: false, fast: false };
    } finally {
      clearTimeout(timer);
    }
  }
}

function sanitizePatch(patch: Partial<Qualification>): Partial<Qualification> {
  const areas = ["JVC", "Dubai Marina", "Downtown", "Business Bay", "Dubai Hills"];
  const next: Partial<Qualification> = {};
  if (patch.intent === "buy" || patch.intent === "rent") next.intent = patch.intent;
  if (typeof patch.budgetMinAed === "number") next.budgetMinAed = patch.budgetMinAed;
  if (typeof patch.budgetMaxAed === "number") next.budgetMaxAed = patch.budgetMaxAed;
  if (typeof patch.area === "string" && areas.includes(patch.area)) next.area = patch.area as Qualification["area"];
  if (typeof patch.bedrooms === "number") next.bedrooms = patch.bedrooms;
  if (
    patch.timeline === "this_month" ||
    patch.timeline === "1_3_months" ||
    patch.timeline === "3_6_months" ||
    patch.timeline === "browsing"
  ) {
    next.timeline = patch.timeline;
  }
  if (patch.financing === "cash" || patch.financing === "mortgage") next.financing = patch.financing;
  if (patch.purpose === "live" || patch.purpose === "invest") next.purpose = patch.purpose;
  return next;
}

export function allowedAmounts(listings: Listing[], qualification: Qualification): number[] {
  return [
    ...listings.map((listing) => listing.priceAed),
    qualification.budgetMinAed ?? 0,
    qualification.budgetMaxAed ?? 0,
  ];
}
