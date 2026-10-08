import { normalize } from "./language";
import type { Language } from "./types";

export const DEFAULT_OPT_OUT_EN = "You are opted out. We will not send further automated messages.";
export const DEFAULT_OPT_OUT_AR = "تم إيقاف الرسائل الآلية. لن نرسل رسائل آلية بعد الآن.";
export const DEFAULT_OPT_IN_EN = "You are opted back in. We can message you again.";
export const DEFAULT_OPT_IN_AR = "تم استئناف الرسائل. يمكننا مراسلتك مرة أخرى.";

/** The whole message is STOP, unsubscribe, or إيقاف. */
export function isOptOut(text: string): boolean {
  const normalized = normalize(text).replace(/[.!?؟]+$/g, "").trim();
  return normalized === "stop" || normalized === "unsubscribe" || normalized === "ايقاف";
}

/** The whole message is START or ابدأ. A later question does not opt the lead back in. */
export function isOptIn(text: string): boolean {
  const normalized = normalize(text).replace(/[.!?؟]+$/g, "").trim();
  return normalized === "start" || normalized === "ابدا";
}

export function optInConfirmation(language: Language): string {
  return language === "ar" ? DEFAULT_OPT_IN_AR : DEFAULT_OPT_IN_EN;
}

export function optOutConfirmation(language: Language, custom: string | null | undefined, brand: string): string {
  const fallback = language === "ar" ? DEFAULT_OPT_OUT_AR : DEFAULT_OPT_OUT_EN;
  const text = custom?.trim() || fallback;
  return text.split("{brand}").join(brand);
}
