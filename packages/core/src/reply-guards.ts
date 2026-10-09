import { asksForIdDocument } from "./guardrails";

/**
 * Checks a drafted reply for things no reviewer should have to judge.
 *
 * Ported from Banowi's agent reply guards. The case that reached a customer
 * was a bracketed label standing in for a URL (`[Order Invoice Link]`).
 * Listing facts still come only from the listings table; this stops a
 * placeholder from being sent as if it were a link.
 */

/** Anything in brackets or angle brackets, short enough to be a label. */
const BRACKETED = /\[[^\]\n]{0,80}\]|<[^>\n]{0,80}>/g;

/** The words that turn a bracketed label into a promise of a URL. */
const LINK_WORDS = /\b(link|url|invoice|href|insert)\b/i;

/**
 * Placeholders where a link should be.
 *
 * A real URL inside the brackets, or markdown `[label](https://…)`, is left
 * alone. A label that only promises a link is rejected.
 */
export function fabricatedLinkIssues(reply: string): string[] {
  for (const match of reply.matchAll(BRACKETED)) {
    const token = match[0];
    if (/https?:\/\//i.test(token)) continue;
    if (reply[(match.index ?? 0) + token.length] === "(") continue;
    if (!LINK_WORDS.test(token)) continue;
    return [
      `You wrote "${token}" where a link should be. That is a placeholder, not a URL. ` +
        "Remove it and say plainly what you can share from the listings.",
    ];
  }
  return [];
}

const MULTIPLIERS: Record<string, number> = {
  k: 1_000,
  thousand: 1_000,
  "ألف": 1_000,
  "الف": 1_000,
  "آلاف": 1_000,
  "الاف": 1_000,
  m: 1_000_000,
  mn: 1_000_000,
  million: 1_000_000,
  millions: 1_000_000,
  "مليون": 1_000_000,
  "ملايين": 1_000_000,
};

const NUMBER_TOKEN =
  /(\+?)(\d[\d,]*(?:\.\d+)?)(?:\s*(k|mn|m|thousand|millions|million|ألف|الف|آلاف|الاف|مليون|ملايين)(?![a-z]))?(\s*(?:%|percent|per cent|بالمئة|بالمية|٪))?/gi;
const CURRENCY = /\b(aed|dhs?|dirhams?)\b|درهم|دراهم|د\.إ/i;

/** Arabic-Indic and Persian digits, and the Arabic decimal and thousands marks, as ASCII. */
export function asciiDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, ".")
    .replace(/\u066C/g, ",");
}

/**
 * Amounts that read as a price: a multiplier ("1.2m", "مليون"), a currency next to the number,
 * or five or more digits. Percentages, years, and phone numbers are not prices.
 */
export function priceLikeAmounts(text: string): number[] {
  const source = asciiDigits(text);
  const found: number[] = [];
  for (const match of source.matchAll(NUMBER_TOKEN)) {
    const [whole, plus, digits, unit, percent] = match;
    if (percent) continue;
    const bare = digits.replace(/,/g, "");
    if (plus || (/^0\d{6,}$/.test(bare) && !unit) || (bare.length >= 10 && !digits.includes(","))) continue;
    const base = Number(bare);
    if (!Number.isFinite(base) || base <= 0) continue;
    const start = match.index ?? 0;
    const around = source.slice(Math.max(0, start - 8), start + whole.length + 10);
    const currency = CURRENCY.test(around);
    const multiplier = unit ? MULTIPLIERS[unit.toLowerCase()] ?? 1 : 1;
    const value = Math.round(base * multiplier);
    if (!unit && !currency && Number.isInteger(base) && base >= 1900 && base <= 2100 && bare.length === 4) continue;
    if (unit || currency || bare.replace(/\..*$/, "").length >= 5) found.push(value);
  }
  return found;
}

export interface GroundingContext {
  /** Prices from this turn's `search_listings` result. Nothing else may be quoted as a price. */
  listingAmounts: readonly number[];
  /** Listing rows and retrieved chunk texts of this turn. */
  groundedTexts: readonly string[];
  /** Project, building, and community names the workspace knows about. */
  names: readonly string[];
}

function folded(text: string): string {
  return asciiDigits(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Exact containment, not another model call. A price must match a listing of this turn
 * (within 2%), and a known name must appear in what this turn retrieved.
 */
export function groundingIssues(draft: string, ctx: GroundingContext): string[] {
  const issues: string[] = [];
  const allowed = ctx.listingAmounts.filter((amount) => amount > 0);
  for (const amount of priceLikeAmounts(draft)) {
    const ok = allowed.some((listed) => listed === amount || Math.abs(listed - amount) / listed < 0.02);
    if (!ok) issues.push(`price:${amount}`);
  }
  const text = folded(draft);
  const grounded = ctx.groundedTexts.map(folded);
  for (const name of new Set(ctx.names.map(folded))) {
    if (name.length < 3 || !text.includes(name)) continue;
    if (!grounded.some((row) => row.includes(name))) issues.push(`name:${name}`);
  }
  if (asksForIdDocument(draft)) issues.push("id_document");
  return issues;
}
