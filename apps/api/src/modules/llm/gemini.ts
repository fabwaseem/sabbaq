import { Injectable, Logger } from "@nestjs/common";
import {
  faqClassifyPrompt,
  faqLabelFromModel,
  llmCostUsd,
  attachWawBeforeIsolate,
  finishModelReply,
  keepsConfiguredNames,
  knowledgeAnswerFromModel,
  knowledgeAnswerPrompt,
  replyIsSafe,
  transcribeCostUsd,
  type AgentGender,
  type KnowledgeHit,
  type Listing,
  type Outbound,
  type Qualification,
} from "@sabbaq/core";
import { loadConfig } from "../common/config";
import { geminiUsable } from "./llm-gate";
import { LLM_CIRCUIT_OPEN_MS, LlmCircuit } from "./llm-circuit";
import { extractPrompt, replyPrompt, sanitizePatch, type PersonaPrompt } from "./llm-prompt";
import { llmFailureLine, llmOutcome, type LlmFailureReason, type LlmUsage } from "./llm-types";

export type { LlmUsage } from "./llm-types";

/** Consecutive Gemini failures before the breaker opens. */
export const GEMINI_CIRCUIT_FAILURES = 3;
/** How long the breaker stays open before one trial call. */
export const GEMINI_CIRCUIT_OPEN_MS = LLM_CIRCUIT_OPEN_MS;
/**
 * Shared budget for every model call on one inbound turn.
 * Reply and extraction run together, so a hang waits about max(extract, reply),
 * and each call is still clipped so the pair stays under ~6s.
 */
export const GEMINI_TURN_BUDGET_MS = 5_400;
const MIN_FALLBACK_MS = 200;

type GeminiFailure = { ok: false; fast: boolean; reason: Exclude<LlmFailureReason, "safety-rejected">; elapsedMs: number };
type GeminiSuccess = { ok: true; text: string; inputTokens: number; outputTokens: number; elapsedMs: number };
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
  private readonly circuit = new LlmCircuit(this.log, "Gemini");
  private fallbackOn = true;

  readonly provider = "gemini" as const;

  get configured(): boolean {
    return Boolean(this.config.geminiApiKey.trim()) && geminiUsable();
  }

  get replyTimeoutMs(): number {
    return this.config.geminiReplyTimeoutMs;
  }

  get extractTimeoutMs(): number {
    return this.config.geminiExtractTimeoutMs;
  }

  get circuitOpen(): boolean {
    return this.circuit.isOpen();
  }

  /** Tests advance the breaker without waiting out the cooldown. */
  setClock(now: () => number) {
    this.circuit.now = now;
  }

  /** Off skips the second model after a primary failure. Unset stays on. */
  allowFallback(on: boolean) {
    this.fallbackOn = on;
  }

  async extract(
    text: string,
    timeoutMs = this.config.geminiExtractTimeoutMs,
  ): Promise<{ patch: Partial<Qualification>; usage: LlmUsage | null }> {
    if (!this.configured || text.trim().length < 2) return { patch: {}, usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { patch: {}, usage: null };
    const result = await this.generate(
      this.config.geminiExtractModel,
      [{ text: extractPrompt(text) }],
      true,
      timeoutMs,
    );
    if (!result.ok) {
      this.note(this.config.geminiExtractModel, result);
      return { patch: {}, usage: this.failed("extract", this.config.geminiExtractModel, result) };
    }
    this.circuit.success();
    const usage = this.usage("extract", this.config.geminiExtractModel, result.inputTokens, result.outputTokens, 0, "ok");
    try {
      const parsed = JSON.parse(result.text) as Partial<Qualification>;
      return { patch: sanitizePatch(parsed), usage };
    } catch {
      this.log.warn(llmFailureLine("Gemini", this.config.geminiExtractModel, "5xx", result.elapsedMs));
      return {
        patch: {},
        usage: { ...usage, outcome: llmOutcome("gemini", "http_error"), usd: usage.usd },
      };
    }
  }

  async classifyFaq(
    text: string,
    labels: string[],
    timeoutMs = this.config.geminiExtractTimeoutMs,
  ): Promise<{ label: string | null; usage: LlmUsage | null }> {
    if (!this.configured || labels.length === 0 || text.trim().length < 2) return { label: null, usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { label: null, usage: null };
    const result = await this.generate(this.config.geminiExtractModel, [{ text: faqClassifyPrompt(text, labels) }], false, timeoutMs);
    if (!result.ok) {
      this.note(this.config.geminiExtractModel, result);
      return { label: null, usage: this.failed("extract", this.config.geminiExtractModel, result) };
    }
    this.circuit.success();
    return {
      label: faqLabelFromModel(result.text, labels),
      usage: this.usage("extract", this.config.geminiExtractModel, result.inputTokens, result.outputTokens, 0, "ok"),
    };
  }

  async answerFromKnowledge(
    question: string,
    hits: ReadonlyArray<Pick<KnowledgeHit, "title" | "text">>,
    language: "en" | "ar",
    timeoutMs = this.config.geminiReplyTimeoutMs,
  ): Promise<{ text: string | null; usage: LlmUsage | null }> {
    if (!this.configured || hits.length === 0 || !question.trim()) return { text: null, usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { text: null, usage: null };
    const prompt = knowledgeAnswerPrompt(question, hits, language);
    const result = await this.generate(this.config.geminiReplyModel, [{ text: prompt }], false, timeoutMs);
    if (!result.ok) {
      this.note(this.config.geminiReplyModel, result);
      return { text: null, usage: this.failed("reply", this.config.geminiReplyModel, result) };
    }
    this.circuit.success();
    return {
      text: knowledgeAnswerFromModel(result.text),
      usage: this.usage("reply", this.config.geminiReplyModel, result.inputTokens, result.outputTokens, 0, "ok"),
    };
  }

  async polish(
    outbound: Outbound,
    language: "en" | "ar",
    allowedAmounts: number[],
    timeoutMs = this.config.geminiReplyTimeoutMs,
    agentGender: AgentGender | null = null,
    protectedNames: string[] = [],
    persona: PersonaPrompt | null = null,
  ): Promise<{ text: string; usage: LlmUsage | null }> {
    if (outbound.verbatim) return { text: outbound.text, usage: null };
    if (!this.configured) return { text: outbound.text, usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { text: outbound.text, usage: null };
    const prompt = replyPrompt(outbound.text, language, agentGender, persona);
    const deadline = this.circuit.now() + timeoutMs;
    const primary = await this.generate(this.config.geminiReplyModel, [{ text: prompt }], false, timeoutMs);
    const chosen = primary.ok
      ? { result: primary, model: this.config.geminiReplyModel }
      : await this.fallbackReply(prompt, primary, deadline);
    if (!chosen) {
      if (!primary.ok) this.note(this.config.geminiReplyModel, primary);
      return {
        text: outbound.text,
        usage: primary.ok ? null : this.failed("reply", this.config.geminiReplyModel, primary),
      };
    }
    this.circuit.success();
    const { result, model } = chosen;
    if (!result.text.trim()) return { text: outbound.text, usage: null };
    const usage = this.usage("reply", model, result.inputTokens, result.outputTokens, 0, "ok");
    const safe = replyIsSafe(result.text, {
      allowedAmounts: allowedAmounts.filter((amount) => amount > 0),
      viewingConfirmed: /confirmed|تم تأكيد/i.test(outbound.text),
    });
    if (!safe) {
      this.log.warn(llmFailureLine("Gemini", model, "safety-rejected", result.elapsedMs));
      return { text: outbound.text, usage: { ...usage, outcome: llmOutcome("gemini", "rejected") } };
    }
    const finished = finishReply(result.text, language, protectedNames);
    if (!finished || !keepsConfiguredNames(outbound.text, finished, protectedNames)) {
      return { text: outbound.text, usage };
    }
    return { text: finished, usage };
  }

  async transcribe(
    buffer: Buffer,
    mimeType: string,
    timeoutMs = this.config.geminiReplyTimeoutMs,
  ): Promise<{ text: string; usage: LlmUsage | null }> {
    if (!this.configured) return { text: "", usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { text: "", usage: null };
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
      this.note(this.config.geminiTranscribeModel, result);
      return { text: "", usage: this.failed("transcribe", this.config.geminiTranscribeModel, result) };
    }
    this.circuit.success();
    const seconds = Math.max(5, Math.round(buffer.length / 4000));
    return {
      text: result.text.trim(),
      usage: this.usage(
        "transcribe",
        this.config.geminiTranscribeModel,
        result.inputTokens,
        result.outputTokens,
        seconds,
        "ok",
      ),
    };
  }

  private note(model: string, result: GeminiFailure) {
    this.log.warn(llmFailureLine("Gemini", model, result.reason, result.elapsedMs));
    this.circuit.failure();
  }

  private failed(lane: LlmUsage["lane"], model: string, result: GeminiFailure): LlmUsage {
    return this.usage(lane, model, 0, 0, 0, result.reason === "timeout" ? "timeout" : "http_error");
  }

  private async fallbackReply(
    prompt: string,
    primary: GeminiResult,
    deadline: number,
  ): Promise<{ result: GeminiSuccess; model: string } | null> {
    if (primary.ok) return { result: primary, model: this.config.geminiReplyModel };
    if (!this.fallbackOn) return null;
    const model = this.config.geminiReplyFallbackModel;
    const remaining = deadline - this.circuit.now();
    if (!model || model === this.config.geminiReplyModel || !primary.fast || remaining < MIN_FALLBACK_MS) {
      return null;
    }
    const second = await this.generate(model, [{ text: prompt }], false, remaining);
    if (!second.ok) {
      this.log.warn(llmFailureLine("Gemini", model, second.reason, second.elapsedMs));
      return null;
    }
    return { result: second, model };
  }

  private usage(
    lane: LlmUsage["lane"],
    model: string,
    inputTokens: number,
    outputTokens: number,
    audioSeconds: number,
    kind: "ok" | "timeout" | "http_error" | "rejected",
  ): LlmUsage {
    const usd =
      kind === "ok" || kind === "rejected"
        ? lane === "transcribe"
          ? transcribeCostUsd(audioSeconds) + llmCostUsd("extract", inputTokens, outputTokens)
          : llmCostUsd(lane === "reply" ? "reply" : "extract", inputTokens, outputTokens)
        : 0;
    return { lane, model, inputTokens, outputTokens, audioSeconds, usd, outcome: llmOutcome("gemini", kind) };
  }

  private async generate(
    model: string,
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>,
    json: boolean,
    timeoutMs: number,
  ): Promise<GeminiResult> {
    const started = this.circuit.now();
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
      const elapsedMs = this.circuit.now() - started;
      if (!response.ok) {
        const reason = response.status === 429 ? "429" : "5xx";
        return { ok: false, fast: response.status === 429 || response.status === 503, reason, elapsedMs };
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
        elapsedMs,
      };
    } catch {
      return { ok: false, fast: false, reason: "timeout", elapsedMs: this.circuit.now() - started };
    } finally {
      clearTimeout(timer);
    }
  }
}

function finishReply(text: string, language: "en" | "ar", names: string[] = []): string {
  const finished = finishModelReply(text, language);
  return language === "ar" ? attachWawBeforeIsolate(finished, names) : finished;
}

export function allowedAmounts(listings: Listing[], qualification: Qualification): number[] {
  return [
    ...listings.map((listing) => listing.priceAed),
    qualification.budgetMinAed ?? 0,
    qualification.budgetMaxAed ?? 0,
  ];
}
