import { Injectable, Logger, Optional } from "@nestjs/common";
import {
  EMBEDDING_DIMS,
  EMBEDDING_MODEL,
  faqClassifyPrompt,
  faqLabelFromModel,
  attachWawBeforeIsolate,
  finishModelReply,
  keepsConfiguredNames,
  knowledgeAnswerFromModel,
  knowledgeAnswerPrompt,
  openaiCostUsd,
  replyIsSafe,
  type AgentGender,
  type KnowledgeHit,
  type Outbound,
  type Qualification,
} from "@sabbaq/core";
import OpenAI, { APIConnectionTimeoutError, APIError, APIUserAbortError, toFile } from "openai";
import { loadConfig } from "../common/config";
import { LlmCircuit } from "./llm-circuit";
import { EXTRACT_MAX_TOKENS, EXTRACTION_SCHEMA, REPLY_MAX_TOKENS, extractPrompt, replyPrompt, sanitizePatch, type PersonaPrompt } from "./llm-prompt";
import { llmFailureLine, llmOutcome, type LlmFailureReason, type LlmUsage } from "./llm-types";
import { EmbeddingError } from "../knowledge/knowledge-ingest";
import { PrismaService } from "../common/prisma.service";
import { withSystemScope } from "../workspace/workspace-scope";

type ChatClient = {
  chat: {
    completions: {
      create: (
        body: {
          model: string;
          temperature: number;
          max_completion_tokens: number;
          messages: Array<{
            role: "user";
            content: string | Array<{ type: "text"; text: string } | { type: "file"; file: { filename: string; file_data: string } }>;
          }>;
          response_format?: {
            type: "json_schema";
            json_schema: {
              name: string;
              strict: boolean;
              schema: { [key: string]: unknown };
            };
          };
        },
        options?: { signal?: AbortSignal },
      ) => Promise<{
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      }>;
    };
  };
  embeddings?: {
    create: (
      body: { model: string; input: string[]; dimensions: number },
      options?: { signal?: AbortSignal },
    ) => Promise<{
      data?: Array<{ embedding?: number[]; index?: number }>;
      usage?: { prompt_tokens?: number; total_tokens?: number };
    }>;
  };
  audio: {
    transcriptions: {
      create: (
        body: { file: unknown; model: string; response_format?: "json" },
        options?: { signal?: AbortSignal },
      ) => Promise<{
        text?: string;
        usage?: { type?: string; input_tokens?: number; output_tokens?: number };
      }>;
    };
  };
};

const EMBED_CONCURRENCY = 2;
const EMBED_TIMEOUT_MS = 30_000;
const SCANNED_TIMEOUT_MS = 120_000;
const SCANNED_MAX_TOKENS = 8_000;

type CallFailure = { ok: false; reason: Exclude<LlmFailureReason, "safety-rejected">; elapsedMs: number };
type CallSuccess = { ok: true; text: string; inputTokens: number; outputTokens: number; elapsedMs: number };
type CallResult = CallFailure | CallSuccess;

@Injectable()
export class OpenAIService {
  private readonly log = new Logger(OpenAIService.name);
  private readonly config = loadConfig();
  private readonly circuit = new LlmCircuit(this.log, "OpenAI");
  private injected: ChatClient | null = null;
  private sdk: OpenAI | null = null;
  private tokenDay = "";
  private tokensToday = 0;
  private embedActive = 0;
  private readonly embedWaiting: Array<() => void> = [];

  readonly provider = "openai" as const;

  constructor(@Optional() private readonly prisma?: PrismaService) {}

  get configured(): boolean {
    return Boolean(this.config.openaiApiKey);
  }

  get replyTimeoutMs(): number {
    return this.config.openaiReplyTimeoutMs;
  }

  get extractTimeoutMs(): number {
    return this.config.openaiExtractTimeoutMs;
  }

  get circuitOpen(): boolean {
    return this.circuit.isOpen();
  }

  /** Tests inject a fake client. The API key is never written to logs. */
  setClient(client: ChatClient) {
    this.injected = client;
  }

  setClock(now: () => number) {
    this.circuit.now = now;
  }

  async extract(
    text: string,
    timeoutMs = this.config.openaiExtractTimeoutMs,
  ): Promise<{ patch: Partial<Qualification>; usage: LlmUsage | null }> {
    if (!this.configured || text.trim().length < 2) return { patch: {}, usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { patch: {}, usage: null };
    if (await this.capReached()) return { patch: {}, usage: null };
    const result = await this.complete(this.config.openaiExtractModel, extractPrompt(text), true, timeoutMs);
    if (!result.ok) {
      this.note(this.config.openaiExtractModel, result);
      return { patch: {}, usage: this.failed("extract", this.config.openaiExtractModel, result) };
    }
    this.circuit.success();
    this.noteTokens(result.inputTokens, result.outputTokens);
    const usage = this.usage("extract", this.config.openaiExtractModel, result.inputTokens, result.outputTokens, "ok");
    try {
      const parsed = JSON.parse(result.text) as Partial<Qualification>;
      return { patch: sanitizePatch(parsed), usage };
    } catch {
      this.log.warn(llmFailureLine("OpenAI", this.config.openaiExtractModel, "5xx", result.elapsedMs));
      return { patch: {}, usage: { ...usage, outcome: llmOutcome("openai", "http_error"), usd: 0 } };
    }
  }

  async classifyFaq(
    text: string,
    labels: string[],
    timeoutMs = this.config.openaiExtractTimeoutMs,
  ): Promise<{ label: string | null; usage: LlmUsage | null }> {
    if (!this.configured || labels.length === 0 || text.trim().length < 2) return { label: null, usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { label: null, usage: null };
    if (await this.capReached()) return { label: null, usage: null };
    const result = await this.complete(this.config.openaiExtractModel, faqClassifyPrompt(text, labels), false, timeoutMs);
    if (!result.ok) {
      this.note(this.config.openaiExtractModel, result);
      return { label: null, usage: this.failed("extract", this.config.openaiExtractModel, result) };
    }
    this.circuit.success();
    this.noteTokens(result.inputTokens, result.outputTokens);
    return {
      label: faqLabelFromModel(result.text, labels),
      usage: this.usage("extract", this.config.openaiExtractModel, result.inputTokens, result.outputTokens, "ok"),
    };
  }

  async polish(
    outbound: Outbound,
    language: "en" | "ar",
    allowedAmounts: number[],
    timeoutMs = this.config.openaiReplyTimeoutMs,
    agentGender: AgentGender | null = null,
    protectedNames: string[] = [],
    persona: PersonaPrompt | null = null,
  ): Promise<{ text: string; usage: LlmUsage | null }> {
    if (outbound.verbatim) return { text: outbound.text, usage: null };
    if (!this.configured) return { text: outbound.text, usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { text: outbound.text, usage: null };
    if (await this.capReached()) return { text: outbound.text, usage: null };
    const result = await this.complete(
      this.config.openaiReplyModel,
      replyPrompt(outbound.text, language, agentGender, persona),
      false,
      timeoutMs,
    );
    if (!result.ok) {
      this.note(this.config.openaiReplyModel, result);
      return { text: outbound.text, usage: this.failed("reply", this.config.openaiReplyModel, result) };
    }
    this.circuit.success();
    this.noteTokens(result.inputTokens, result.outputTokens);
    if (!result.text.trim()) return { text: outbound.text, usage: null };
    const usage = this.usage("reply", this.config.openaiReplyModel, result.inputTokens, result.outputTokens, "ok");
    const safe = replyIsSafe(result.text, {
      allowedAmounts: allowedAmounts.filter((amount) => amount > 0),
      viewingConfirmed: /confirmed|تم تأكيد/i.test(outbound.text),
    });
    if (!safe) {
      this.log.warn(llmFailureLine("OpenAI", this.config.openaiReplyModel, "safety-rejected", result.elapsedMs));
      return { text: outbound.text, usage: { ...usage, outcome: llmOutcome("openai", "rejected") } };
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
    timeoutMs = this.config.openaiReplyTimeoutMs,
  ): Promise<{ text: string; usage: LlmUsage | null }> {
    if (!this.configured) return { text: "", usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { text: "", usage: null };
    if (await this.capReached()) return { text: "", usage: null };
    const started = this.circuit.now();
    try {
      const file = await toFile(buffer, audioName(mimeType), { type: mimeType || "audio/ogg" });
      const response = await this.client().audio.transcriptions.create(
        {
          file,
          model: this.config.openaiTranscribeModel,
          response_format: "json",
        },
        { signal: AbortSignal.timeout(timeoutMs) },
      );
      const elapsedMs = this.circuit.now() - started;
      const text = response.text?.trim() ?? "";
      const inputTokens = response.usage?.type === "tokens" ? (response.usage.input_tokens ?? 0) : 0;
      const outputTokens = response.usage?.type === "tokens" ? (response.usage.output_tokens ?? 0) : 0;
      this.circuit.success();
      this.noteTokens(inputTokens, outputTokens);
      return {
        text,
        usage: this.usage("transcribe", this.config.openaiTranscribeModel, inputTokens, outputTokens, "ok"),
      };
    } catch (error) {
      const elapsedMs = this.circuit.now() - started;
      const reason = failureReason(error);
      this.note(this.config.openaiTranscribeModel, { ok: false, reason, elapsedMs });
      return {
        text: "",
        usage: this.failed("transcribe", this.config.openaiTranscribeModel, { ok: false, reason, elapsedMs }),
      };
    }
  }

  private note(model: string, result: CallFailure) {
    this.log.warn(llmFailureLine("OpenAI", model, result.reason, result.elapsedMs));
    this.circuit.failure();
  }

  private failed(lane: LlmUsage["lane"], model: string, result: CallFailure): LlmUsage {
    return this.usage(lane, model, 0, 0, result.reason === "timeout" ? "timeout" : "http_error");
  }

  private usage(
    lane: LlmUsage["lane"],
    model: string,
    inputTokens: number,
    outputTokens: number,
    kind: "ok" | "timeout" | "http_error" | "rejected",
  ): LlmUsage {
    const usd = kind === "ok" || kind === "rejected" ? openaiCostUsd(inputTokens, outputTokens) : 0;
    return {
      lane,
      model,
      inputTokens,
      outputTokens,
      audioSeconds: 0,
      usd,
      outcome: llmOutcome("openai", kind),
    };
  }

  /**
   * Knowledge embeddings. At most two requests run at once so a large file cannot starve replies.
   * Throws `EmbeddingError`; `retryable` is false for a missing key or a rejected request.
   */
  async embed(texts: string[]): Promise<{ vectors: number[][]; inputTokens: number }> {
    if (texts.length === 0) return { vectors: [], inputTokens: 0 };
    if (!this.injected && !this.configured) throw new EmbeddingError("embeddings_unavailable", false);
    const client = this.client().embeddings;
    if (!client) throw new EmbeddingError("embeddings_unavailable", false);
    await this.embedSlot();
    try {
      const response = await client.create(
        { model: EMBEDDING_MODEL, input: texts, dimensions: EMBEDDING_DIMS },
        { signal: AbortSignal.timeout(EMBED_TIMEOUT_MS) },
      );
      const rows = [...(response.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      const vectors = rows.map((row) => row.embedding ?? []);
      if (vectors.length !== texts.length || vectors.some((vector) => vector.length !== EMBEDDING_DIMS || vector.some((value) => !Number.isFinite(value)))) {
        throw new EmbeddingError("embedding_shape", true);
      }
      return { vectors, inputTokens: response.usage?.prompt_tokens ?? response.usage?.total_tokens ?? 0 };
    } catch (error) {
      if (error instanceof EmbeddingError) throw error;
      const status = error instanceof APIError ? error.status : undefined;
      const permanent = status === 400 || status === 401 || status === 403 || status === 404;
      throw new EmbeddingError(permanent ? "embedding_rejected" : `embedding_${failureReason(error)}`, !permanent);
    } finally {
      this.embedRelease();
    }
  }

  /**
   * One search query on the reply path. It skips the ingest slots so a large file cannot
   * delay a reply, and it uses the reply's own time budget.
   */
  async embedQuery(text: string, timeoutMs = this.config.openaiExtractTimeoutMs): Promise<{ vector: number[]; inputTokens: number }> {
    if (!this.injected && !this.configured) throw new EmbeddingError("embeddings_unavailable", false);
    const client = this.client().embeddings;
    if (!client) throw new EmbeddingError("embeddings_unavailable", false);
    if (timeoutMs <= 0) throw new EmbeddingError("embedding_timeout", true);
    try {
      const response = await client.create(
        { model: EMBEDDING_MODEL, input: [text], dimensions: EMBEDDING_DIMS },
        { signal: AbortSignal.timeout(Math.min(timeoutMs, EMBED_TIMEOUT_MS)) },
      );
      const vector = response.data?.[0]?.embedding ?? [];
      if (vector.length !== EMBEDDING_DIMS || vector.some((value) => !Number.isFinite(value))) throw new EmbeddingError("embedding_shape", true);
      return { vector, inputTokens: response.usage?.prompt_tokens ?? response.usage?.total_tokens ?? 0 };
    } catch (error) {
      if (error instanceof EmbeddingError) throw error;
      const status = error instanceof APIError ? error.status : undefined;
      const permanent = status === 400 || status === 401 || status === 403 || status === 404;
      throw new EmbeddingError(permanent ? "embedding_rejected" : `embedding_${failureReason(error)}`, !permanent);
    }
  }

  async answerFromKnowledge(
    question: string,
    hits: ReadonlyArray<Pick<KnowledgeHit, "title" | "text">>,
    language: "en" | "ar",
    timeoutMs = this.config.openaiReplyTimeoutMs,
  ): Promise<{ text: string | null; usage: LlmUsage | null }> {
    if (!this.configured || hits.length === 0 || !question.trim()) return { text: null, usage: null };
    if (this.circuit.blocking() || timeoutMs <= 0) return { text: null, usage: null };
    if (await this.capReached()) return { text: null, usage: null };
    const result = await this.complete(this.config.openaiReplyModel, knowledgeAnswerPrompt(question, hits, language), false, timeoutMs);
    if (!result.ok) {
      this.note(this.config.openaiReplyModel, result);
      return { text: null, usage: this.failed("reply", this.config.openaiReplyModel, result) };
    }
    this.circuit.success();
    this.noteTokens(result.inputTokens, result.outputTokens);
    return {
      text: knowledgeAnswerFromModel(result.text),
      usage: this.usage("reply", this.config.openaiReplyModel, result.inputTokens, result.outputTokens, "ok"),
    };
  }

  /**
   * Text of a scanned PDF (no text layer), read by the reply model from the file itself.
   * Throws `EmbeddingError` so the ingest job can tell a retry from a permanent failure.
   */
  async readScannedPdf(buffer: Buffer, filename: string): Promise<{ text: string; inputTokens: number; outputTokens: number; usd: number; model: string }> {
    if (!this.injected && !this.configured) throw new EmbeddingError("No text found", false);
    const model = this.config.openaiReplyModel;
    try {
      const response = await this.client().chat.completions.create(
        {
          model,
          temperature: 0,
          max_completion_tokens: SCANNED_MAX_TOKENS,
          messages: [
            {
              role: "user",
              content: [
                { type: "file", file: { filename: filename.replace(/[^\w.-]+/g, "_").slice(0, 80) || "document.pdf", file_data: `data:application/pdf;base64,${buffer.toString("base64")}` } },
                {
                  type: "text",
                  text: "Transcribe all readable text from this document, page by page, in its original language. Keep numbers, percentages, and names exactly as printed. Return only the text. If nothing is readable, return NONE.",
                },
              ],
            },
          ],
        },
        { signal: AbortSignal.timeout(SCANNED_TIMEOUT_MS) },
      );
      const raw = response.choices?.[0]?.message?.content?.trim() ?? "";
      const inputTokens = response.usage?.prompt_tokens ?? 0;
      const outputTokens = response.usage?.completion_tokens ?? 0;
      this.noteTokens(inputTokens, outputTokens);
      return { text: /^none\.?$/i.test(raw) ? "" : raw, inputTokens, outputTokens, usd: openaiCostUsd(inputTokens, outputTokens), model };
    } catch (error) {
      if (error instanceof EmbeddingError) throw error;
      const status = error instanceof APIError ? error.status : undefined;
      const permanent = status === 400 || status === 401 || status === 403 || status === 404 || status === 413;
      throw new EmbeddingError(permanent ? "No text found" : `vision_${failureReason(error)}`, !permanent);
    }
  }

  private async embedSlot(): Promise<void> {
    if (this.embedActive < EMBED_CONCURRENCY) {
      this.embedActive += 1;
      return;
    }
    await new Promise<void>((resolve) => this.embedWaiting.push(resolve));
  }

  private embedRelease() {
    const next = this.embedWaiting.shift();
    if (next) next();
    else this.embedActive = Math.max(0, this.embedActive - 1);
  }

  private async complete(model: string, prompt: string, json: boolean, timeoutMs: number): Promise<CallResult> {
    const started = this.circuit.now();
    try {
      const response = await this.client().chat.completions.create(
        {
          model,
          temperature: json ? 0 : 0.4,
          max_completion_tokens: json ? EXTRACT_MAX_TOKENS : REPLY_MAX_TOKENS,
          messages: [{ role: "user", content: prompt }],
          response_format: json
            ? {
                type: "json_schema",
                json_schema: {
                  name: "qualification",
                  strict: true,
                  schema: EXTRACTION_SCHEMA as unknown as { [key: string]: unknown },
                },
              }
            : undefined,
        },
        { signal: AbortSignal.timeout(timeoutMs) },
      );
      const text = response.choices?.[0]?.message?.content ?? "";
      return {
        ok: true,
        text,
        inputTokens: response.usage?.prompt_tokens ?? 0,
        outputTokens: response.usage?.completion_tokens ?? 0,
        elapsedMs: this.circuit.now() - started,
      };
    } catch (error) {
      return {
        ok: false,
        reason: failureReason(error),
        elapsedMs: this.circuit.now() - started,
      };
    }
  }

  private async capReached(): Promise<boolean> {
    const cap = this.config.openaiDailyTokenCap;
    if (!(cap > 0)) return false;
    const day = new Date().toISOString().slice(0, 10);
    if (this.tokenDay !== day) {
      this.tokenDay = day;
      this.tokensToday = await this.tokensFromDb();
    }
    if (this.tokensToday >= cap) {
      this.log.warn("OpenAI daily token cap reached; canned fallback");
      return true;
    }
    return false;
  }

  private noteTokens(inputTokens: number, outputTokens: number) {
    if (!(this.config.openaiDailyTokenCap > 0)) return;
    const day = new Date().toISOString().slice(0, 10);
    if (this.tokenDay !== day) {
      this.tokenDay = day;
      this.tokensToday = 0;
    }
    this.tokensToday += inputTokens + outputTokens;
  }

  private async tokensFromDb(): Promise<number> {
    const prisma = this.prisma;
    if (!prisma) return 0;
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    try {
      const rows = await withSystemScope(async () => await prisma.costEvent.findMany({
          where: { createdAt: { gte: start }, detail: { startsWith: "openai_" } },
          select: { inputTokens: true, outputTokens: true },
        }),
      );
      return rows.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
    } catch {
      return 0;
    }
  }

  private client(): ChatClient {
    if (this.injected) return this.injected;
    if (!this.sdk) this.sdk = new OpenAI({ apiKey: this.config.openaiApiKey });
    return this.sdk as unknown as ChatClient;
  }
}

function finishReply(text: string, language: "en" | "ar", names: string[] = []): string {
  const finished = finishModelReply(text, language);
  return language === "ar" ? attachWawBeforeIsolate(finished, names) : finished;
}

function failureReason(error: unknown): Exclude<LlmFailureReason, "safety-rejected"> {
  if (
    error instanceof APIConnectionTimeoutError ||
    error instanceof APIUserAbortError ||
    (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError"))
  ) {
    return "timeout";
  }
  if (error instanceof APIError && error.status === 429) return "429";
  return "5xx";
}

function audioName(mimeType: string): string {
  const mime = mimeType.toLowerCase();
  if (mime.includes("mpeg") || mime.includes("mp3")) return "note.mp3";
  if (mime.includes("wav")) return "note.wav";
  if (mime.includes("mp4")) return "note.mp4";
  if (mime.includes("webm")) return "note.webm";
  return "note.ogg";
}
