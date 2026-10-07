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

@Injectable()
export class GeminiService {
  private readonly log = new Logger(GeminiService.name);
  private readonly config = loadConfig();

  get configured(): boolean {
    return Boolean(this.config.geminiApiKey);
  }

  async extract(text: string): Promise<{ patch: Partial<Qualification>; usage: LlmUsage | null }> {
    if (!this.configured || text.trim().length < 2) return { patch: {}, usage: null };
    const prompt = [
      "Extract only what the lead explicitly said about a property search.",
      "Return JSON with keys: intent (buy|rent|null), budgetMinAed (number|null), budgetMaxAed (number|null),",
      "area (JVC|Dubai Marina|Downtown|Business Bay|Dubai Hills|null), bedrooms (number|null, 0 for studio),",
      "timeline (this_month|1_3_months|3_6_months|browsing|null), financing (cash|mortgage|null), purpose (live|invest|null).",
      "Use null when the message does not say it. Do not guess. Message:",
      text,
    ].join("\n");
    const result = await this.generate(this.config.geminiExtractModel, [{ text: prompt }], true);
    if (!result) return { patch: {}, usage: null };
    const usage = this.usage("extract", this.config.geminiExtractModel, result.inputTokens, result.outputTokens, 0);
    try {
      const parsed = JSON.parse(result.text) as Partial<Qualification>;
      return { patch: sanitizePatch(parsed), usage };
    } catch (error) {
      this.log.warn(`Extract JSON parse failed: ${String(error)}`);
      return { patch: {}, usage };
    }
  }

  async polish(outbound: Outbound, language: "en" | "ar", allowedAmounts: number[]): Promise<{ text: string; usage: LlmUsage | null }> {
    if (!this.configured) return { text: outbound.text, usage: null };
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
    const result = await this.generate(this.config.geminiReplyModel, [{ text: prompt }], false);
    if (!result) return { text: outbound.text, usage: null };
    const usage = this.usage("reply", this.config.geminiReplyModel, result.inputTokens, result.outputTokens, 0);
    const safe = replyIsSafe(result.text, {
      allowedAmounts: allowedAmounts.filter((amount) => amount > 0),
      viewingConfirmed: /confirmed|تم تأكيد/i.test(outbound.text),
    });
    return { text: safe ? result.text.trim() : outbound.text, usage };
  }

  async transcribe(buffer: Buffer, mimeType: string): Promise<{ text: string; usage: LlmUsage | null }> {
    if (!this.configured) return { text: "", usage: null };
    const result = await this.generate(
      this.config.geminiTranscribeModel,
      [
        { text: "Transcribe this voice note. The speaker may mix English and Gulf Arabic. Return only the words." },
        { inlineData: { mimeType: mimeType || "audio/ogg", data: buffer.toString("base64") } },
      ],
      false,
    );
    if (!result) return { text: "", usage: null };
    const seconds = Math.max(5, Math.round(buffer.length / 4000));
    return {
      text: result.text.trim(),
      usage: this.usage("transcribe", this.config.geminiTranscribeModel, result.inputTokens, result.outputTokens, seconds),
    };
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

  private async generate(
    model: string,
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>,
    json: boolean,
  ): Promise<{ text: string; inputTokens: number; outputTokens: number } | null> {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.config.geminiApiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: json
            ? { temperature: 0, responseMimeType: "application/json" }
            : { temperature: 0.4 },
        }),
      });
      const body = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        error?: { message?: string };
      };
      if (!response.ok) {
        this.log.warn(`Gemini ${model} failed: ${body.error?.message ?? response.status}`);
        return null;
      }
      const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
      return {
        text,
        inputTokens: body.usageMetadata?.promptTokenCount ?? Math.ceil(JSON.stringify(parts).length / 4),
        outputTokens: body.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4),
      };
    } catch (error) {
      this.log.warn(`Gemini request error: ${String(error)}`);
      return null;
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
