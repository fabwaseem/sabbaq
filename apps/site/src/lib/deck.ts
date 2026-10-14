import deckJson from "@/content/deck.json";
import type { Locale } from "./config";
import { applySiteNumbers, type SiteNumbers, siteNumbers } from "./site-numbers";

type DeckSlot = { id: string; en: string; ar: string; removed: boolean };

const slots = new Map((deckJson as DeckSlot[]).map((slot) => [slot.id, slot]));

export function deckSlot(id: string): DeckSlot | undefined {
  return slots.get(id);
}

/** Deck text for a locale. Removed slots and unpublished English placeholders are empty. */
export function slot(
  locale: Locale,
  id: string,
  vars?: Record<string, string | number>,
  numbers: SiteNumbers = siteNumbers,
): string {
  const row = slots.get(id);
  if (!row || row.removed) return "";
  let text = row[locale];
  if (!text || text === "[removed]" || text.startsWith("[EN live")) return "";
  text = applySiteNumbers(text, numbers);
  if (vars) {
    text = text.replace(/\{([^{}]+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
  }
  return text;
}

export function slotList(locale: Locale, id: string): string[] {
  return slot(locale, id)
    .split(" · ")
    .map((part) => part.trim())
    .filter(Boolean);
}

/** "We do" rows. y8 is the backup row and is shown after y4. */
export const TRUST_YES_ORDER = [1, 2, 3, 4, 8, 5, 6, 7] as const;

/** home.s10.y* is the source. sec.check.y* is the same string. */
export function trustYes(locale: Locale, n: number): string {
  return slot(locale, `home.s10.y${n}`);
}

export function homeFaqs(locale: Locale): { q: string; a: string }[] {
  return Array.from({ length: 8 }, (_, index) => {
    const n = index + 1;
    return { q: slot(locale, `home.s13.q${n}`), a: slot(locale, `home.s13.a${n}`) };
  }).filter((item) => item.q && item.a);
}

export function pricingFaqs(locale: Locale): { q: string; a: string }[] {
  return Array.from({ length: 10 }, (_, index) => {
    const n = index + 1;
    return { q: slot(locale, `pricing.d1.faq.q${n}`), a: slot(locale, `pricing.d1.faq.a${n}`) };
  }).filter((item) => item.q && item.a);
}
