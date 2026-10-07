import { embedLatin, isolateLtr } from "./bidi";
import { normalize } from "./language";
import { formatAed } from "./money";
import type { Language, Listing, Qualification } from "./types";

export interface RankedListing {
  listing: Listing;
  alternative: boolean;
}

const REF_LIKE = /\b[a-z]{2,6}(?:-[a-z0-9]+){2,}\b/;

export function findMentioned(text: string, listings: Listing[]): Listing[] {
  const n = normalize(text);
  const byRef = listings.filter((listing) => n.includes(normalize(listing.ref)));
  if (byRef.length) return byRef;
  return listings.filter((listing) => {
    const building = normalize(listing.building);
    return building.length > 3 && n.includes(building);
  });
}

export function matchListings(q: Qualification, listings: Listing[], limit = 3): Listing[] {
  return rankListings(q, listings, limit).map((row) => row.listing);
}

/**
 * Exact bedroom matches come first. Nearby sizes are labelled alternatives,
 * and only when fewer than `limit` listings match the requested count.
 */
export function rankListings(q: Qualification, listings: Listing[], limit = 3): RankedListing[] {
  const scored = listings
    .map((listing) => ({ listing, score: scoreListing(q, listing) }))
    .filter((row) => row.score >= 20);
  const byFit = (a: { listing: Listing; score: number }, b: { listing: Listing; score: number }) =>
    b.score - a.score || a.listing.priceAed - b.listing.priceAed;
  if (q.bedrooms == null) {
    return scored
      .sort(byFit)
      .slice(0, limit)
      .map((row) => ({ listing: row.listing, alternative: false }));
  }
  const exact = scored.filter((row) => row.listing.bedrooms === q.bedrooms).sort(byFit);
  if (exact.length >= limit) {
    return exact.slice(0, limit).map((row) => ({ listing: row.listing, alternative: false }));
  }
  const nearby = scored
    .filter((row) => row.listing.bedrooms !== q.bedrooms)
    .sort((a, b) => {
      const delta = Math.abs(a.listing.bedrooms - q.bedrooms!) - Math.abs(b.listing.bedrooms - q.bedrooms!);
      if (delta !== 0) return delta;
      return byFit(a, b);
    });
  return [
    ...exact.map((row) => ({ listing: row.listing, alternative: false })),
    ...nearby.slice(0, limit - exact.length).map((row) => ({ listing: row.listing, alternative: true })),
  ];
}

function scoreListing(q: Qualification, listing: Listing): number {
  if (q.intent === "buy" && listing.purpose !== "sale") return -1;
  if (q.intent === "rent" && listing.purpose !== "rent") return -1;
  let score = 0;
  if (q.area) score += listing.community === q.area ? 50 : -15;
  if (q.bedrooms != null) {
    const delta = Math.abs(listing.bedrooms - q.bedrooms);
    if (delta === 0) score += 30;
    else if (delta === 1) score += 12;
    else score -= 8;
  }
  if (q.budgetMaxAed != null) {
    const floor = q.budgetMinAed ?? 0;
    if (listing.priceAed <= q.budgetMaxAed && listing.priceAed >= floor * 0.7) score += 30;
    else if (listing.priceAed <= q.budgetMaxAed * 1.08) score += 8;
    else score -= 25;
  } else if (q.budgetMinAed != null && listing.priceAed >= q.budgetMinAed) {
    score += 10;
  }
  return score;
}

export function formatListingLine(
  listing: Listing,
  language: Language,
  alternative = false,
): string {
  if (language === "ar") return formatArabicListingLine(listing, alternative);
  const beds = listing.bedrooms === 0 ? "Studio" : `${listing.bedrooms}BR`;
  const price =
    listing.purpose === "rent" ? `${formatAed(listing.priceAed)} / year` : formatAed(listing.priceAed);
  const community = listing.community === "Downtown" ? "Downtown Dubai" : listing.community;
  const line = `${listing.ref} — ${beds} · ${listing.building}, ${community} · ${price} · ${listing.sizeSqft} sqft · ${listing.bathrooms} bath · ${listing.furnishing}`;
  return alternative ? `Alternative · ${line}` : line;
}

function formatArabicListingLine(listing: Listing, alternative: boolean): string {
  const community = listing.community === "Downtown" ? "Downtown Dubai" : listing.community;
  const price =
    listing.purpose === "rent"
      ? `${isolateLtr(formatAed(listing.priceAed))} سنوياً`
      : isolateLtr(formatAed(listing.priceAed));
  const details = [
    embedLatin(`${listing.building}, ${community}`),
    arabicBeds(listing.bedrooms),
    arabicBaths(listing.bathrooms),
    arabicFurnishing(listing.furnishing),
    `${isolateLtr(listing.sizeSqft.toLocaleString("en-US"))} قدم مربع`,
    price,
  ];
  const head = `• ${isolateLtr(listing.ref)}`;
  return alternative ? `${head} · بديل · ${details.join(" · ")}` : `${head} · ${details.join(" · ")}`;
}

function arabicBeds(count: number): string {
  if (count === 0) return "استوديو";
  if (count === 1) return "غرفة نوم";
  if (count === 2) return "غرفتين نوم";
  return `${isolateLtr(String(count))} غرف نوم`;
}

function arabicBaths(count: number): string {
  if (count === 1) return "حمام";
  if (count === 2) return "حمامين";
  return `${isolateLtr(String(count))} حمامات`;
}

function arabicFurnishing(value: string): string {
  const n = value.toLowerCase();
  if (n.includes("unfurnished")) return "غير مفروشة";
  if (n.includes("semi") || n.includes("partial")) return "شبه مفروشة";
  if (n.includes("furnished")) return "مفروشة";
  if (/[\u0600-\u06FF]/.test(value) && !/[A-Za-z]/.test(value)) return value;
  return embedLatin(value);
}

export function answerFromListings(
  text: string,
  listings: Listing[],
  language: Language,
): string | null {
  const n = normalize(text);
  const asks =
    /\b(price|cost|how much|available|sqft|size|still on)\b/.test(n) ||
    /(سعر|متاح|مساح|كم السعر|لسه موجود)/.test(n);
  const mentioned = findMentioned(text, listings);
  if (mentioned.length === 0) {
    if (!asks || !hasSpecificListingReference(text)) return null;
    return language === "ar"
      ? "أجاوب عن السعر والمساحة من قائمة عقارات المكتب فقط، وما لقيت هذا العقار في القائمة."
      : "I only answer price and size from this brokerage's listing list, and that one is not on it.";
  }
  if (!asks && mentioned.length > 3) return null;
  const beds = text.match(/(\d)\s*[- ]?(bed|br)/i);
  const filtered = beds
    ? mentioned.filter((listing) => listing.bedrooms === Number(beds[1]))
    : mentioned;
  const rows = (filtered.length ? filtered : mentioned).slice(0, 3);
  const intro =
    language === "ar" ? "من قائمة المكتب الحالية:" : "From the current listing list:";
  const lines = rows.map((listing) => formatListingLine(listing, language));
  return `${intro}\n${lines.join(language === "ar" ? "\n\n" : "\n")}`;
}

/** A listing id such as JVC-S-9-99, not a general area or bedroom count. */
export function hasSpecificListingReference(text: string): boolean {
  return REF_LIKE.test(normalize(text));
}

export function sharedFact<T>(listings: Listing[], pick: (listing: Listing) => T): T | null {
  if (listings.length === 0) return null;
  const first = pick(listings[0]);
  return listings.every((listing) => pick(listing) === first) ? first : null;
}
