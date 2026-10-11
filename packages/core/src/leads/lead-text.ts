import { isolateLtr, isolateModelRuns } from "../messaging/bidi";

/**
 * Product name that must never appear in lead-facing or agent WhatsApp text.
 * The brokerage assistant name is fine. This token is not.
 */
const PRODUCT_NAME =
  /\bSabbaq(?:'s)?\b|(?<![\u0600-\u06FF])سبّ?اق(?![\u0600-\u06FF])/gi;

/** True when the whole value is the product name, in English or Arabic. */
export function isProductName(value: string): boolean {
  return /^(?:sabbaq|سبّاق|سباق)$/i.test(value.trim());
}

/** Drop the product name from model text. Leaves the brokerage assistant name alone. */
export function scrubProductName(text: string): string {
  PRODUCT_NAME.lastIndex = 0;
  return text
    .replace(PRODUCT_NAME, "")
    .replace(/[^\S\n]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/^[^\S\n]+|[^\S\n]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Conservative hamza fixes for Arabic model output.
 * Longer phrases first. Already-correct spellings are left unchanged.
 */
const HAMZA_FIXES: Array<[RegExp, string]> = [
  [/إنشاء الله/g, "إن شاء الله"],
  [/انشاء الله/g, "إن شاء الله"],
  [/إنشاءالله/g, "إن شاء الله"],
  [/انشاءالله/g, "إن شاء الله"],
  [/ان شاء الله/g, "إن شاء الله"],
  [/هل السكن أم/g, "هل للسكن أم"],
  [/أأكد/g, "أؤكد"],
  [/اأكد/g, "أؤكد"],
  [/للتاكيد/g, "للتأكيد"],
  [/التاكيد/g, "التأكيد"],
  [/تاكيد/g, "تأكيد"],
  [/واذا(?=$|[^\u0600-\u06FF])/g, "وإذا"],
  [/فاذا(?=$|[^\u0600-\u06FF])/g, "فإذا"],
  [/(^|[^\u0600-\u06FF])اذا(?=$|[^\u0600-\u06FF])/g, "$1إذا"],
];

export function correctArabicOrthography(text: string): string {
  return HAMZA_FIXES.reduce((current, [pattern, replacement]) => current.replace(pattern, replacement), text);
}

/** Shared last step for Arabic and English model replies. */
export function finishModelReply(text: string, language: "en" | "ar"): string {
  const scrubbed = scrubProductName(text);
  if (!scrubbed) return "";
  if (language !== "ar") return scrubbed;
  return attachWawBeforeIsolate(isolateModelRuns(correctArabicOrthography(scrubbed)));
}

/** "و Layla" and "و ⁨Layla⁩" both become "و⁨Layla⁩". Words like وهو are left alone. */
export function attachWawBeforeIsolate(text: string, names: string[] = []): string {
  let next = text.replace(/و[^\S\n]+(?=\u2068)/g, "و");
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed.length < 2) continue;
    const isolated = isolateLtr(trimmed);
    const pattern = new RegExp(`و[^\\S\\n]+(?:\\u2068)?${escapeRegExp(trimmed)}(?:\\u2069)?`, "g");
    next = next.replace(pattern, `و${isolated}`);
  }
  return next;
}

/** True when every configured name that the template used is still spelled the same way. */
export function keepsConfiguredNames(template: string, rewritten: string, names: string[]): boolean {
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed.length < 2) continue;
    if (template.includes(trimmed) && !rewritten.includes(trimmed)) return false;
  }
  return true;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
