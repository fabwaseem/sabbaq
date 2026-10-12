import { normalize } from "./language";
import type { Language } from "../shared/types";

export const DEFAULT_OPT_OUT_EN = "You are opted out. We will not send further automated messages.";
export const DEFAULT_OPT_OUT_AR = "تم إيقاف الرسائل الآلية. لن نرسل رسائل آلية بعد الآن.";
export const DEFAULT_OPT_IN_EN = "You are opted back in. We can message you again.";
export const DEFAULT_OPT_IN_AR = "تم استئناف الرسائل. يمكننا مراسلتك مرة أخرى.";

/** Whole-message keywords. Arabic forms are compared after diacritics and alef folding. */
const OPT_OUT_KEYWORDS = new Set(["stop", "unsubscribe", "ايقاف", "توقف", "الغاء الاشتراك"]);
const OPT_IN_KEYWORDS = new Set(["start", "ابدا"]);
/** Meta's marketing opt-out quick reply, plus the payload names used on that button. */
const META_OPT_OUT_PAYLOADS = new Set(["stop promotions", "opt out", "opt-out", "opt_out"]);

/** The whole message is STOP, UNSUBSCRIBE, إيقاف, توقف, or الغاء الاشتراك. */
export function isOptOut(text: string, extra: readonly string[] = []): boolean {
  const word = keyword(text);
  if (OPT_OUT_KEYWORDS.has(word)) return true;
  return extra.some((item) => item.trim() !== "" && keyword(item) === word);
}

/** The whole message is START or ابدأ. A later question does not opt the lead back in. */
export function isOptIn(text: string): boolean {
  return OPT_IN_KEYWORDS.has(keyword(text));
}

/** A template quick-reply payload Meta sends when the lead taps opt-out. */
export function isMetaOptOutPayload(value: string): boolean {
  return META_OPT_OUT_PAYLOADS.has(keyword(value));
}

export function isOptOutSignal(
  text: string,
  selectionId?: string | null,
  buttonPayload?: string | null,
  extra: readonly string[] = [],
): boolean {
  if (isOptOut(text, extra) || isMetaOptOutPayload(text)) return true;
  return [selectionId, buttonPayload].some((value) => Boolean(value && (isOptOut(value, extra) || isMetaOptOutPayload(value))));
}

export function isOptInSignal(text: string, ...payloads: Array<string | null | undefined>): boolean {
  if (isOptIn(text)) return true;
  return payloads.some((value) => Boolean(value && isOptIn(value)));
}

/** Button payload wins over a typed keyword so the ledger records how the lead opted out. */
export function optOutSource(_text: string, ...payloads: Array<string | null | undefined>): "button" | "keyword" {
  if (payloads.some((value) => Boolean(value && (isOptOut(value) || isMetaOptOutPayload(value))))) return "button";
  return "keyword";
}

export function optInSource(text: string, ...payloads: Array<string | null | undefined>): "button" | "keyword" {
  if (payloads.some((value) => Boolean(value && isOptIn(value)))) return "button";
  return isOptIn(text) ? "keyword" : "button";
}

/** Explicit marketing opt-in. A first inbound message is service consent, not this. */
export function isMarketingConsent(selectionId?: string | null): boolean {
  return (selectionId ?? "").trim().toLowerCase() === "consent:marketing";
}

export function optInConfirmation(language: Language): string {
  return language === "ar" ? DEFAULT_OPT_IN_AR : DEFAULT_OPT_IN_EN;
}

export function optOutConfirmation(language: Language, custom: string | null | undefined, brand: string): string {
  const fallback = language === "ar" ? DEFAULT_OPT_OUT_AR : DEFAULT_OPT_OUT_EN;
  const text = custom?.trim() || fallback;
  return text.split("{brand}").join(brand);
}

function keyword(value: string): string {
  return normalize(value).replace(/[.!?؟]+$/g, "").trim();
}
