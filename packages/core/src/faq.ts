import { normalize } from "./language";
import type { Language } from "./types";

export interface FaqEntry {
  label: string;
  answerEn: string;
  answerAr: string;
  keywords: string[];
}

/** Keyword match wins. The model may only choose a label from this list. */
export function matchFaq(text: string, faqs: FaqEntry[] | null | undefined): FaqEntry | null {
  if (!faqs?.length || !text.trim()) return null;
  const normalized = normalize(text);
  for (const faq of faqs) {
    for (const word of faq.keywords) {
      const key = normalize(word);
      if (key && normalized.includes(key)) return faq;
    }
  }
  return null;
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
