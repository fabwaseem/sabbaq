import { embedLatin } from "../messaging/bidi";
import type { Language } from "../shared/types";

export const DISCLOSURE_SILENCE_MS = 30 * 24 * 60 * 60 * 1000;

export const DEFAULT_DISCLOSURE_EN =
  "You're chatting with {brand}'s AI assistant; an agent can take over anytime.";
export const DEFAULT_DISCLOSURE_AR =
  "أنت تتحدث مع المساعد الذكي لدى {brand}، ويمكن لوكيل أن يتولى المحادثة في أي وقت.";

export interface DisclosureCopy {
  disclosureEn?: string | null;
  disclosureAr?: string | null;
  /** Product mode. An empty setting still uses the default line. */
  disclosureRequired?: boolean;
}

/** Null in demo mode unless the workspace already stored a line. */
export function disclosureLine(language: Language, brand: string, copy?: DisclosureCopy | null): string | null {
  const custom = (language === "ar" ? copy?.disclosureAr : copy?.disclosureEn)?.trim() ?? "";
  const template = custom || (copy?.disclosureRequired ? (language === "ar" ? DEFAULT_DISCLOSURE_AR : DEFAULT_DISCLOSURE_EN) : "");
  if (!template) return null;
  const name = language === "ar" ? embedLatin(brand) : brand;
  return template.split("{brand}").join(name);
}

/** Prepend the exact line. A later polish pass must not be the thing that adds it. */
export function attachDisclosure(text: string, line: string | null | undefined): string {
  const exact = line?.trim() ?? "";
  if (!exact || text.includes(exact)) return text;
  return text.trim() ? `${exact}\n\n${text}` : exact;
}

/**
 * Product mode can store a custom line, but it still has to say this is an AI.
 * The Arabic default uses "المساعد الذكي", which is accepted along with the shorter phrases.
 */
export function disclosureIdentifiesAssistant(language: Language, text: string): boolean {
  if (language === "ar") {
    return text.includes("الذكاء الاصطناعي") || text.includes("مساعد ذكي") || text.includes("المساعد الذكي");
  }
  return text.includes("AI");
}

/**
 * The first outbound of a conversation, and the first outbound after 30 days
 * without a message. A recent last activity does not disclose again.
 */
export function disclosureDue(
  state: { disclosedAt?: string | null },
  now: Date,
  lastActivityAt?: Date | null,
): boolean {
  if (!state.disclosedAt) return true;
  const anchor = lastActivityAt?.getTime();
  if (anchor == null || !Number.isFinite(anchor)) return false;
  return now.getTime() - anchor >= DISCLOSURE_SILENCE_MS;
}
