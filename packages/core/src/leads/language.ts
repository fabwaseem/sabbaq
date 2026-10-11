import type { Language } from "../shared/types";

export function normalize(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\u066b/g, ".")
    .replace(/\u066c/g, "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[,،]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Null when the message has no letters, so the conversation keeps its language. */
export function detectLanguage(text: string): Language | null {
  const arabic = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (arabic === 0 && latin === 0) return null;
  if (arabic > 0 && latin === 0) return "ar";
  if (latin > 0 && arabic === 0) return "en";
  return arabic >= latin ? "ar" : "en";
}

export function wordCount(text: string): number {
  return normalize(text).split(" ").filter(Boolean).length;
}
