import { ANY_AREA } from "../leads/areas";
import { embedLatin, isolateLtr } from "../messaging/bidi";
import { normalize } from "../leads/language";
import { formatAed } from "../billing/money";
import type { Language, Listing, Qualification } from "../shared/types";

export interface RankedListing {
  listing: Listing;
  alternative: boolean;
  /** Same area, at most about 10% above budgetMax. Never a different area over budget. */
  overBudget?: boolean;
}

const REF_LIKE = /\b[a-z]{2,6}(?:-[a-z0-9]+){2,}\b/;

/**
 * A listing the assistant may describe. A row without permit data (undefined) is allowed;
 * a missing or expired permit is not. `today` is YYYY-MM-DD.
 */
export function permitValid(
  listing: Pick<Listing, "permitNumber" | "permitExpiresOn">,
  today = new Date().toISOString().slice(0, 10),
): boolean {
  if (listing.permitNumber === undefined) return true;
  if (!listing.permitNumber?.trim()) return false;
  if (!listing.permitExpiresOn) return true;
  const expiry = new Date(listing.permitExpiresOn);
  if (Number.isNaN(expiry.getTime())) return false;
  return expiry.toISOString().slice(0, 10) >= today;
}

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

const BUDGET_SLACK = 1.1;

/**
 * Same area and beds within budget, then nearby beds within budget, then the
 * same area at most ~10% over budget (labelled). A different area is offered
 * only when it is inside budgetMax.
 */
export function rankListings(q: Qualification, listings: Listing[], limit = 3): RankedListing[] {
  const pool = listings.filter((listing) => fitsPurpose(q, listing));
  const same = pool.filter((listing) => inArea(q, listing));
  const other = q.area && q.area !== ANY_AREA ? pool.filter((listing) => listing.community !== q.area) : [];
  const rows: RankedListing[] = [];
  const take = (list: Listing[], alternative: boolean, overBudget: boolean) => {
    for (const listing of list) {
      if (rows.length >= limit) return;
      if (rows.some((row) => row.listing.ref === listing.ref)) continue;
      rows.push({ listing, alternative, overBudget });
    }
  };
  take(same.filter((listing) => withinBudget(q, listing.priceAed) && bedDelta(q, listing) === 0).sort(byPrice), false, false);
  take(
    same.filter((listing) => withinBudget(q, listing.priceAed) && bedDelta(q, listing) > 0).sort(byBedsThenPrice(q)),
    true,
    false,
  );
  take(same.filter((listing) => slightlyOver(q, listing.priceAed)).sort(byBedsThenPrice(q)), true, true);
  take(other.filter((listing) => withinBudget(q, listing.priceAed)).sort(byBedsThenPrice(q)), true, false);
  return rows;
}

function fitsPurpose(q: Qualification, listing: Listing): boolean {
  if (q.intent === "buy" && listing.purpose !== "sale") return false;
  if (q.intent === "rent" && listing.purpose !== "rent") return false;
  return true;
}

function inArea(q: Qualification, listing: Listing): boolean {
  return !q.area || q.area === ANY_AREA || listing.community === q.area;
}

function withinBudget(q: Qualification, price: number): boolean {
  if (q.budgetMaxAed == null) return true;
  return price <= q.budgetMaxAed;
}

function slightlyOver(q: Qualification, price: number): boolean {
  if (q.budgetMaxAed == null) return false;
  return price > q.budgetMaxAed && price <= Math.round(q.budgetMaxAed * BUDGET_SLACK);
}

function bedDelta(q: Qualification, listing: Listing): number {
  if (q.bedrooms == null) return 0;
  return Math.abs(listing.bedrooms - q.bedrooms);
}

function byPrice(a: Listing, b: Listing): number {
  return a.priceAed - b.priceAed;
}

function byBedsThenPrice(q: Qualification): (a: Listing, b: Listing) => number {
  return (a, b) => bedDelta(q, a) - bedDelta(q, b) || a.priceAed - b.priceAed;
}

export function formatListingLine(
  listing: Listing,
  language: Language,
  alternative = false,
  overBudget = false,
  areaLabels?: Record<string, string>,
): string {
  if (language === "ar") return formatArabicListingLine(listing, alternative, overBudget, areaLabels);
  const beds = listing.bedrooms === 0 ? "Studio" : `${listing.bedrooms}BR`;
  const price =
    listing.purpose === "rent" ? `${formatAed(listing.priceAed)} / year` : formatAed(listing.priceAed);
  const community = listing.community === "Downtown" ? "Downtown Dubai" : listing.community;
  const line = `${listing.ref} — ${beds} · ${listing.building}, ${community} · ${price} · ${listing.sizeSqft} sqft · ${listing.bathrooms} bath · ${listing.furnishing}`;
  if (overBudget) return `Slightly over budget · ${line}`;
  return alternative ? `Alternative · ${line}` : line;
}

const AREA_AR: Record<string, string> = {
  "Dubai Marina": "دبي مارينا",
  Downtown: "وسط المدينة",
  "Business Bay": "الخليج التجاري",
  "Dubai Hills": "دبي هيلز",
};

/** Arabic area first. Latin building and ref stay in their own isolates, separated by middots. */
function formatArabicListingLine(
  listing: Listing,
  alternative: boolean,
  overBudget: boolean,
  areaLabels?: Record<string, string>,
): string {
  const price =
    listing.purpose === "rent"
      ? `${isolateLtr(formatAed(listing.priceAed))} سنوياً`
      : isolateLtr(formatAed(listing.priceAed));
  const area = areaLabels?.[listing.community] ?? AREA_AR[listing.community];
  const parts = [
    area ?? embedLatin(listing.community),
    embedLatin(listing.building),
    isolateLtr(listing.ref),
    arabicBeds(listing.bedrooms),
    arabicBaths(listing.bathrooms),
    arabicFurnishing(listing.furnishing),
    `${isolateLtr(listing.sizeSqft.toLocaleString("en-US"))} قدم مربع`,
    price,
  ];
  if (overBudget) parts.push("أعلى من الميزانية قليلاً");
  else if (alternative) parts.push("بديل");
  return `• ${parts.join(" · ")}`;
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
