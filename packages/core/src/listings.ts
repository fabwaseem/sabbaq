import { normalize } from "./language";
import { formatAed } from "./money";
import type { Language, Listing, Qualification } from "./types";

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
  const scored = listings
    .map((listing) => ({ listing, score: scoreListing(q, listing) }))
    .filter((row) => row.score >= 20)
    .sort((a, b) => b.score - a.score || a.listing.priceAed - b.listing.priceAed);
  return scored.slice(0, limit).map((row) => row.listing);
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

export function formatListingLine(listing: Listing, language: Language): string {
  const beds =
    listing.bedrooms === 0
      ? language === "ar"
        ? "استوديو"
        : "Studio"
      : language === "ar"
        ? listing.bedrooms === 1
          ? "غرفة"
          : listing.bedrooms === 2
            ? "غرفتين"
            : `${listing.bedrooms} غرف`
        : `${listing.bedrooms}BR`;
  const price =
    listing.purpose === "rent"
      ? `${formatAed(listing.priceAed)} / ${language === "ar" ? "سنة" : "year"}`
      : formatAed(listing.priceAed);
  const community = listing.community === "Downtown" ? "Downtown Dubai" : listing.community;
  return `${listing.ref} — ${beds} · ${listing.building}, ${community} · ${price} · ${listing.sizeSqft} sqft · ${listing.bathrooms} bath · ${listing.furnishing}`;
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
    if (!asks) return null;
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
  return `${intro}\n${rows.map((listing) => formatListingLine(listing, language)).join("\n")}`;
}

export function sharedFact<T>(listings: Listing[], pick: (listing: Listing) => T): T | null {
  if (listings.length === 0) return null;
  const first = pick(listings[0]);
  return listings.every((listing) => pick(listing) === first) ? first : null;
}
