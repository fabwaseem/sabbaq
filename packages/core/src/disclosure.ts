import { embedLatin } from "./bidi";
import type { Language } from "./types";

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
