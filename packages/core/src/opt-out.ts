import { normalize } from "./language";
import type { Language } from "./types";

export const DEFAULT_OPT_OUT_EN = "You are opted out. We will not send further automated messages.";
export const DEFAULT_OPT_OUT_AR = "تم إيقاف الرسائل الآلية. لن نرسل رسائل آلية بعد الآن.";

/** The whole message is STOP, unsubscribe, or إيقاف. */
export function isOptOut(text: string): boolean {
  const normalized = normalize(text).replace(/[.!?؟]+$/g, "").trim();
  return normalized === "stop" || normalized === "unsubscribe" || normalized === "ايقاف";
}

export function optOutConfirmation(language: Language, custom: string | null | undefined, brand: string): string {
  const fallback = language === "ar" ? DEFAULT_OPT_OUT_AR : DEFAULT_OPT_OUT_EN;
  const text = custom?.trim() || fallback;
  return text.split("{brand}").join(brand);
}
