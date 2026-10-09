import type { FaqEntry } from "./faq";
import { normalize } from "./language";

export const KNOWLEDGE_KINDS = ["faq", "note", "url", "file"] as const;
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number];

export const KNOWLEDGE_STATUSES = ["queued", "syncing", "ready", "error", "stale"] as const;
export type KnowledgeStatus = (typeof KNOWLEDGE_STATUSES)[number];

export const EMBEDDING_MODEL = "text-embedding-3-large";
export const EMBEDDING_DIMS = 1024;
export const EMBEDDING_USD_PER_MILLION_TOKENS = 0.13;

export const CHUNK_TARGET_TOKENS = 400;
export const CHUNK_OVERLAP_TOKENS = 60;
export const MAX_NOTE_CHARS = 50_000;
export const MAX_SOURCE_TITLE = 120;
/** Failed ingests retry until this many attempts, then stay in `error` until the source is edited. */
export const MAX_INGEST_ATTEMPTS = 5;

export type KnowledgeLanguage = "en" | "ar" | "mixed";

export interface ChunkDraft {
  ordinal: number;
  /** Shown to the model. Arabic is not folded. */
  text: string;
  /** Searched. `normalize()` plus tatweel stripped. */
  textNorm: string;
  tokenCount: number;
}

export function isKnowledgeKind(value: unknown): value is KnowledgeKind {
  return typeof value === "string" && (KNOWLEDGE_KINDS as readonly string[]).includes(value);
}

export function stripTatweel(text: string): string {
  return text.replace(/\u0640/g, "");
}

/** Search form of a chunk. `normalize` itself is shared with the guardrails and stays unchanged. */
export function searchText(text: string): string {
  return normalize(stripTatweel(text));
}

const ARABIC = /[\u0600-\u06FF]/g;
const LATIN = /[A-Za-z]/g;

/** Close enough for chunk sizing and cost estimates. Arabic runs at about 2.5 characters a token, Latin at about 4. */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).length;
  const arabic = (trimmed.match(ARABIC) ?? []).length;
  return Math.max(words, Math.ceil(arabic / 2.5 + (trimmed.length - arabic) / 4));
}

/** `mixed` when the smaller script is at least a fifth of the letters. */
export function documentLanguage(text: string): KnowledgeLanguage {
  const arabic = (text.match(ARABIC) ?? []).length;
  const latin = (text.match(LATIN) ?? []).length;
  if (arabic + latin === 0) return "en";
  if (Math.min(arabic, latin) / (arabic + latin) >= 0.2) return "mixed";
  return arabic > latin ? "ar" : "en";
}

interface Section {
  heading: string | null;
  paragraphs: string[];
}

const MARKDOWN_HEADING = /^#{1,6}\s+(.+)$/;

function isBareHeading(block: string): boolean {
  return !block.includes("\n") && block.length <= 80 && !/[.!?؟:،,;]$/.test(block) && /[\p{L}]/u.test(block);
}

function sectionsOf(text: string): Section[] {
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const sections: Section[] = [];
  let current: Section = { heading: null, paragraphs: [] };
  blocks.forEach((block, index) => {
    const [first = "", ...rest] = block.split("\n");
    const markdown = MARKDOWN_HEADING.exec(first.trim());
    const bare = !markdown && index < blocks.length - 1 && isBareHeading(block);
    if (markdown || bare) {
      if (current.heading !== null || current.paragraphs.length) sections.push(current);
      current = { heading: (markdown ? markdown[1] : block).trim(), paragraphs: [] };
      const body = markdown ? rest.join("\n").trim() : "";
      if (body) current.paragraphs.push(body);
      return;
    }
    current.paragraphs.push(block);
  });
  if (current.heading !== null || current.paragraphs.length) sections.push(current);
  return sections;
}

const NUMERIC = /^[(\[]?[-+]?(aed|usd|درهم)?[\d٠-٩۰-۹][\d٠-٩۰-۹.,٫٬/%]*[)\]]?$/i;
const CURRENCY = /^(aed|usd|dhs?|درهم|دولار)$/i;

function numeric(word: string | undefined): boolean {
  return word !== undefined && NUMERIC.test(word);
}

/** True when a cut between these two words would split one amount, like "1 150 000" or "AED 18". */
function bound(before: string | undefined, after: string | undefined): boolean {
  if (!numeric(after)) return false;
  return numeric(before) || (before !== undefined && CURRENCY.test(before));
}

/** Moves a cut back to the start of the amount it would split, or forward past it when the amount opens the piece. */
function safeCut(words: string[], cut: number, floor: number): number {
  let at = cut;
  while (at > floor + 1 && bound(words[at - 1], words[at])) at -= 1;
  if (at > floor + 1 || !bound(words[at - 1], words[at])) return at;
  at = cut;
  while (at < words.length && bound(words[at - 1], words[at])) at += 1;
  return at;
}

function splitWords(text: string, budget: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let start = 0;
  while (start < words.length) {
    let end = start + 1;
    while (end < words.length && estimateTokens(words.slice(start, end + 1).join(" ")) <= budget) end += 1;
    if (end < words.length) end = safeCut(words, end, start);
    out.push(words.slice(start, end).join(" "));
    start = end;
  }
  return out;
}

function splitLong(paragraph: string, budget: number): string[] {
  if (estimateTokens(paragraph) <= budget) return [paragraph];
  const sentences = paragraph.split(/(?<=[.!?؟])\s+/).filter(Boolean);
  return sentences.flatMap((sentence) => (estimateTokens(sentence) <= budget ? [sentence] : splitWords(sentence, budget)));
}

function tail(text: string, tokens: number): string {
  const words = text.split(/\s+/).filter(Boolean);
  let start = words.length;
  while (start > 0 && estimateTokens(words.slice(start - 1).join(" ")) <= tokens) start -= 1;
  while (start > 0 && start < words.length && bound(words[start - 1], words[start])) start -= 1;
  return start >= words.length ? "" : words.slice(start).join(" ");
}

/**
 * Splits on headings and blank lines first, then sentences, then words. Each chunk starts with its
 * section heading so "Payment plan" stays attached to "70/30". Neighbouring chunks in a section overlap.
 */
export function chunkKnowledge(
  text: string,
  options: { targetTokens?: number; overlapTokens?: number } = {},
): ChunkDraft[] {
  const target = Math.max(50, options.targetTokens ?? CHUNK_TARGET_TOKENS);
  const overlap = Math.max(0, Math.min(options.overlapTokens ?? CHUNK_OVERLAP_TOKENS, Math.floor(target / 3)));
  const drafts: string[] = [];
  for (const section of sectionsOf(stripTatweel(text))) {
    const heading = section.heading;
    const budget = Math.max(30, target - (heading ? estimateTokens(heading) : 0));
    const units = section.paragraphs.flatMap((paragraph) => splitLong(paragraph, budget));
    if (units.length === 0) {
      if (heading) drafts.push(heading);
      continue;
    }
    let body: string[] = [];
    let fresh = false;
    const emit = () => {
      if (!fresh) return;
      const joined = body.join("\n\n");
      drafts.push(heading ? `${heading}\n${joined}` : joined);
      const carry = overlap > 0 ? tail(joined, overlap) : "";
      body = carry ? [carry] : [];
      fresh = false;
    };
    for (const unit of units) {
      if (fresh && estimateTokens([...body, unit].join("\n\n")) > budget) emit();
      body.push(unit);
      fresh = true;
    }
    emit();
  }
  return drafts.map((chunk, ordinal) => ({ ordinal, text: chunk, textNorm: searchText(chunk), tokenCount: estimateTokens(chunk) }));
}

/** One section per FAQ so each answer is its own chunk with the label as its heading. */
export function faqKnowledgeText(faqs: readonly FaqEntry[] | null | undefined): string {
  return (faqs ?? [])
    .filter((faq) => faq.label.trim() && (faq.answerEn.trim() || faq.answerAr.trim()))
    .map((faq) => [`# ${faq.label.trim()}`, faq.answerEn.trim(), faq.answerAr.trim()].filter(Boolean).join("\n\n"))
    .join("\n\n");
}

export function embeddingCostUsd(tokens: number): number {
  return (Math.max(0, tokens) * EMBEDDING_USD_PER_MILLION_TOKENS) / 1_000_000;
}
