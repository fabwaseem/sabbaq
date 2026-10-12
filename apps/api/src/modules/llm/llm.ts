import { Injectable, Logger, OnModuleInit, Optional } from "@nestjs/common";
import { asksForIdDocument, doNotSayHits, productMode, type AgentGender, type KnowledgeHit, type Outbound, type Qualification } from "@sabbaq/core";
import { killOn, type FlagStore } from "../admin/flags";
import { effectiveProvider } from "../admin/ai-config";
import { GeminiService } from "./gemini";
import type { PersonaPrompt } from "./llm-prompt";
import { geminiBlockedWarning, geminiUsable, llmStartupFault, openaiKeyPresent } from "./llm-gate";
import type { LlmUsage } from "./llm-types";
import { OpenAIService } from "./openai";
import { PrismaService } from "../common/prisma.service";

export type LlmProviderName = "openai" | "gemini" | "off";

/**
 * A rewrite that adds a do-not-say phrase falls back to the engine's own text.
 * A phrase already in the source text came from the brokerage's own copy, so it is kept.
 */
export function guardDoNotSay(
  source: string,
  result: { text: string; usage: LlmUsage | null },
  phrases: readonly string[],
): { text: string; usage: LlmUsage | null } {
  if (!phrases.length || result.text === source) return result;
  const before = new Set(doNotSayHits(source, phrases));
  const added = doNotSayHits(result.text, phrases).filter((phrase) => !before.has(phrase));
  return added.length ? { text: source, usage: result.usage } : result;
}

/** A rewrite that asks the lead for an ID or card number falls back to the engine's own text. */
export function guardIdRequest(source: string, result: { text: string; usage: LlmUsage | null }): { text: string; usage: LlmUsage | null } {
  if (!productMode() || result.text === source || asksForIdDocument(source)) return result;
  return asksForIdDocument(result.text) ? { text: source, usage: result.usage } : result;
}

/** Explicit LLM_PROVIDER wins when that key exists. Otherwise OpenAI, then Gemini. */
export function activeProvider(env: NodeJS.ProcessEnv = process.env): LlmProviderName {
  const explicit = env.LLM_PROVIDER?.trim().toLowerCase();
  const openai = openaiKeyPresent(env);
  const gemini = geminiUsable(env);
  if (explicit === "openai") return openai ? "openai" : gemini ? "gemini" : "off";
  if (explicit === "gemini") return gemini ? "gemini" : openai ? "openai" : "off";
  if (openai) return "openai";
  if (gemini) return "gemini";
  return "off";
}

@Injectable()
export class LlmService implements OnModuleInit {
  private readonly log = new Logger(LlmService.name);

  constructor(
    private readonly gemini: GeminiService,
    private readonly openai: OpenAIService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  onModuleInit(): void {
    const warning = geminiBlockedWarning();
    if (warning) this.log.warn(warning);
    const fault = llmStartupFault();
    if (fault) throw new Error(fault);
  }

  get provider(): LlmProviderName {
    return activeProvider();
  }

  /** The env pick, then the platform and workspace overrides, then kill.llm. Read on each call. */
  async providerNow(workspaceId?: string): Promise<LlmProviderName> {
    const envProvider = this.provider;
    if (!this.prisma) return envProvider;
    let platformProvider: string | null = null;
    let workspaceProvider: string | null = null;
    try {
      const setting = await this.prisma.platformSetting.findUnique({ where: { key: "llm.provider" } });
      platformProvider = setting?.value?.trim() || null;
      if (workspaceId) {
        const row = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { llmProvider: true } });
        workspaceProvider = row?.llmProvider ?? null;
      }
    } catch {
      platformProvider = null;
    }
    const killed = await killOn(this.prisma as unknown as FlagStore, "kill.llm");
    return effectiveProvider({ envProvider, platformProvider, workspaceProvider, killed });
  }

  private async live(): Promise<GeminiService | OpenAIService | null> {
    const name = await this.providerNow();
    if (name === "openai" && this.openai.configured) return this.openai;
    if (name === "gemini" && this.gemini.configured) return this.gemini;
    return null;
  }

  private get active(): GeminiService | OpenAIService | null {
    if (this.provider === "openai" && this.openai.configured) return this.openai;
    if (this.provider === "gemini" && this.gemini.configured) return this.gemini;
    return null;
  }

  get configured(): boolean {
    return this.active != null;
  }

  get replyTimeoutMs(): number {
    return this.active?.replyTimeoutMs ?? 0;
  }

  get extractTimeoutMs(): number {
    return this.active?.extractTimeoutMs ?? 0;
  }

  get circuitOpen(): boolean {
    return this.active?.circuitOpen ?? false;
  }

  classifyFaq(
    text: string,
    labels: string[],
    timeoutMs?: number,
  ): Promise<{ label: string | null; usage: LlmUsage | null }> {
    return this.live().then((client) => (client ? client.classifyFaq(text, labels, timeoutMs) : { label: null, usage: null }));
  }

  /** An answer drawn only from retrieved passages, or null when they do not answer it. */
  answerFromKnowledge(
    question: string,
    hits: ReadonlyArray<Pick<KnowledgeHit, "title" | "text">>,
    language: "en" | "ar",
    timeoutMs?: number,
  ): Promise<{ text: string | null; usage: LlmUsage | null }> {
    return this.live().then((client) => (client ? client.answerFromKnowledge(question, hits, language, timeoutMs) : { text: null, usage: null }));
  }

  extract(text: string, timeoutMs?: number): Promise<{ patch: Partial<Qualification>; usage: LlmUsage | null }> {
    return this.live().then((client) => (client ? client.extract(text, timeoutMs) : { patch: {}, usage: null }));
  }

  polish(
    outbound: Outbound,
    language: "en" | "ar",
    allowedAmounts: number[],
    timeoutMs?: number,
    agentGender: AgentGender | null = null,
    protectedNames: string[] = [],
    persona: PersonaPrompt | null = null,
  ): Promise<{ text: string; usage: LlmUsage | null }> {
    if (outbound.verbatim) return Promise.resolve({ text: outbound.text, usage: null });
    return this.live().then(async (client) => {
      if (!client) return { text: outbound.text, usage: null };
      if (client === this.gemini) await this.applyFallbackSetting();
      return client
        .polish(outbound, language, allowedAmounts, timeoutMs, agentGender, protectedNames, persona)
        .then((result) => guardDoNotSay(outbound.text, result, persona?.doNotSay ?? []))
        .then((result) => guardIdRequest(outbound.text, result));
    });
  }

  private async applyFallbackSetting() {
    if (!this.prisma) return;
    try {
      const setting = await this.prisma.platformSetting.findUnique({ where: { key: "llm.fallback" } });
      this.gemini.allowFallback(setting?.value !== "off");
    } catch {
      this.gemini.allowFallback(true);
    }
  }

  transcribe(
    buffer: Buffer,
    mimeType: string,
    timeoutMs?: number,
  ): Promise<{ text: string; usage: LlmUsage | null }> {
    return this.live().then((client) => (client ? client.transcribe(buffer, mimeType, timeoutMs) : { text: "", usage: null }));
  }
}
