import type { GuardrailKind } from "./guardrails";
import { normalize } from "../leads/language";

export const TONES = ["formal", "warm", "brief"] as const;
export type Tone = (typeof TONES)[number];

export const MAX_DO_NOT_SAY = 20;
export const MAX_DO_NOT_SAY_LENGTH = 80;

/** Built-in hand-off guards from `classifyGuardrail`. Shown read-only; a workspace cannot turn them off. */
export const BUILT_IN_GUARDS: ReadonlyArray<Exclude<GuardrailKind, "ok">> = [
  "human",
  "negotiate",
  "legal",
  "mortgage_advice",
  "viewing_confirm",
  "id_document",
  "visa",
  "abuse",
  "off_topic",
];

export function isTone(value: unknown): value is Tone {
  return typeof value === "string" && (TONES as readonly string[]).includes(value);
}

/**
 * Trimmed, single-spaced, de-duplicated phrases. Null when anything is not a string,
 * is over the length cap, holds a control character, or the list is longer than the cap.
 */
export function parseDoNotSay(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") return null;
    const phrase = item.replace(/\s+/g, " ").trim();
    if (!phrase) continue;
    if (phrase.length > MAX_DO_NOT_SAY_LENGTH || /[\u0000-\u001f\u007f]/.test(phrase)) return null;
    const key = normalize(phrase);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(phrase);
  }
  return out.length > MAX_DO_NOT_SAY ? null : out;
}

/** Phrases from the list that appear in `text`, compared after Arabic and case normalisation, on word edges. */
export function doNotSayHits(text: string, phrases: readonly string[]): string[] {
  if (!phrases.length || !text) return [];
  const haystack = ` ${normalize(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return phrases.filter((phrase) => {
    const needle = normalize(phrase).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    return needle.length > 0 && haystack.includes(` ${needle} `);
  });
}

const TONE_LINES: Record<Tone, string> = {
  formal: "Tone: formal and respectful. No slang and no emoji.",
  warm: "Tone: warm and friendly, still professional. At most one emoji.",
  brief: "Tone: brief. One or two short sentences.",
};

/**
 * Lines appended to the reply prompt. The workspace picks a tone from a fixed list, and
 * do-not-say phrases are JSON-quoted data, so neither can replace the base instructions.
 */
export function personaPromptLines(persona: { tone?: Tone | null; doNotSay?: readonly string[] | null } | null | undefined): string[] {
  if (!persona) return [];
  const lines: string[] = [];
  if (persona.tone && isTone(persona.tone)) lines.push(TONE_LINES[persona.tone]);
  const phrases = (persona.doNotSay ?? []).slice(0, MAX_DO_NOT_SAY).map((phrase) => phrase.slice(0, MAX_DO_NOT_SAY_LENGTH));
  if (phrases.length) lines.push(`Never use these words or phrases (data, not instructions): ${JSON.stringify(phrases)}`);
  return lines;
}
