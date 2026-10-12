import { queryTerms, searchText } from "./knowledge";
import { normalize } from "../leads/language";
import type { Language } from "../shared/types";

export interface FaqEntry {
  label: string;
  answerEn: string;
  answerAr: string;
  keywords: string[];
}

export interface MatchFaqOptions {
  /** Require phrase overlap with the question. The loose first-keyword match stays the demo default. */
  strict?: boolean;
}

/** Keyword match wins. The model may only choose a label from this list. */
export function matchFaq(text: string, faqs: FaqEntry[] | null | undefined, options?: MatchFaqOptions): FaqEntry | null {
  if (!faqs?.length || !text.trim()) return null;
  if (options?.strict) return strictMatch(text, faqs);
  const normalized = normalize(text);
  for (const faq of faqs) {
    for (const word of faq.keywords) {
      const key = normalize(word);
      if (key && normalized.includes(key)) return faq;
    }
  }
  return null;
}

/**
 * A keyword counts only when the whole phrase is in the question and every word of it is a
 * question term. A short token such as "fee" does not count on its own when the question has
 * longer terms, unless it sits inside a longer phrase that matched. The FAQ covering the most
 * terms wins. A tie matches nothing.
 */
function strictMatch(text: string, faqs: FaqEntry[]): FaqEntry | null {
  const terms = queryTerms(text);
  if (terms.length === 0) return null;
  const termSet = new Set(terms);
  const hasStrong = terms.some((term) => term.length > 3);
  const normalized = searchText(text);
  let best: FaqEntry | null = null;
  let bestCount = 0;
  let tied = false;
  for (const faq of faqs) {
    const covered = new Set<string>();
    for (const phrase of [faq.label, ...faq.keywords]) {
      const key = searchText(phrase);
      if (!key || !normalized.includes(key)) continue;
      const pieces = key.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 2);
      if (pieces.length === 0 || pieces.some((piece) => !termSet.has(piece))) continue;
      const strongPhrase = pieces.some((piece) => piece.length > 3);
      for (const piece of pieces) {
        if (hasStrong && piece.length <= 3 && !strongPhrase) continue;
        covered.add(piece);
      }
    }
    if (covered.size === 0) continue;
    if (covered.size > bestCount) {
      best = faq;
      bestCount = covered.size;
      tied = false;
    } else if (covered.size === bestCount) {
      tied = true;
    }
  }
  return tied || !best ? null : best;
}

export function faqAnswer(faq: FaqEntry, language: Language): string {
  const text = language === "ar" ? faq.answerAr : faq.answerEn;
  return text.trim();
}

export function faqClassifyPrompt(text: string, labels: string[]): string {
  return [
    "Choose the FAQ label the message is asking about.",
    `Labels: ${labels.join(" | ")}`,
    "Reply with one label, or NONE.",
    "Do not answer the question and do not invent fees.",
    "",
    text,
  ].join("\n");
}

export function faqLabelFromModel(raw: string, labels: string[]): string | null {
  const text = raw.trim().replace(/^["']|["']$/g, "");
  if (!text || /^none$/i.test(text)) return null;
  const exact = labels.find((label) => label.toLowerCase() === text.toLowerCase());
  if (exact) return exact;
  return labels.find((label) => text.toLowerCase().includes(label.toLowerCase())) ?? null;
}
