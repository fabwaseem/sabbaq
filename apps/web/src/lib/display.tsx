import type { ReactNode } from "react";
import { formatBudgetRange, formatPriceShort, statedBudgetAmount } from "@sabbaq/core";
import type { Locale } from "@/components/preferences";
import type { Qualification } from "@/lib/types";

export type TextPart = { text: string; dir?: "ltr"; nowrap?: boolean };

const AREA_AR: Record<string, string> = {
  "Dubai Marina": "دبي مارينا",
  Downtown: "وسط المدينة",
  "Business Bay": "الخليج التجاري",
  "Dubai Hills": "دبي هيلز",
};

const HANDOFF_AR: Record<string, string> = {
  qualified: "مؤهل",
  negotiate: "تفاوض",
  legal: "قانوني",
  mortgage_advice: "استشارة تمويل",
  human: "شخص حقيقي",
  viewing_confirm: "تأكيد المعاينة",
  id_document: "وثيقة هوية",
  visa: "تأشيرة",
  abuse: "إساءة",
  unanswered: "بلا رد",
  no_match: "لا تطابق",
};

function magnitude(amount: number): { n: string; scale: "m" | "k" | "n" } {
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    const n =
      millions % 1 === 0 ? millions.toFixed(0) : millions.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
    return { n, scale: "m" };
  }
  if (amount >= 10_000) return { n: String(Math.round(amount / 1000)), scale: "k" };
  return { n: Math.round(amount).toLocaleString("en-US"), scale: "n" };
}

const NBSP = "\u00A0";
const SCALE_AR = { m: `${NBSP}مليون درهم`, k: `${NBSP}ألف درهم`, n: `${NBSP}درهم` } as const;

function arabicAmountParts(amount: number): TextPart[] {
  const { n, scale } = magnitude(amount);
  return [
    { text: n, dir: "ltr" },
    { text: SCALE_AR[scale] },
  ];
}

function arabicRangeParts(min: number, max: number): TextPart[] {
  const a = magnitude(min);
  const b = magnitude(max);
  if (a.scale === b.scale) {
    return [
      { text: `${a.n}–${b.n}`, dir: "ltr" },
      { text: SCALE_AR[a.scale] },
    ];
  }
  return [...arabicAmountParts(min), { text: "–", dir: "ltr" }, ...arabicAmountParts(max)];
}

export function budgetParts(min: number | null, max: number | null, locale: Locale): TextPart[] {
  if (min == null && max == null) return [{ text: "—" }];
  if (locale === "en") return [{ text: formatBudgetRange(min, max), dir: "ltr" }];
  if (min != null && max != null && min > 0 && max > min) {
    const stated = statedBudgetAmount(min, max);
    if (stated != null) return [{ text: "حوالي " }, ...arabicAmountParts(stated)];
    return arabicRangeParts(min, max);
  }
  if (max != null && (min == null || min === 0)) return [{ text: "حتى " }, ...arabicAmountParts(max)];
  if (min != null && max == null) return [...arabicAmountParts(min), { text: " فأكثر" }];
  if (max != null) return arabicAmountParts(max);
  return [{ text: "—" }];
}

function compactArabicAmount(amount: number): TextPart[] {
  const { n, scale } = magnitude(amount);
  const unit = scale === "m" ? `${NBSP}مليون` : scale === "k" ? `${NBSP}ألف` : `${NBSP}درهم`;
  return [
    { text: n, dir: "ltr" },
    { text: unit },
  ];
}

/** Inbox need column stays on one line: "~AED 1.2m" / "حوالي 1.2 مليون". */
export function budgetNeedParts(min: number | null, max: number | null, locale: Locale): TextPart[] {
  if (locale === "en") {
    const full = formatBudgetRange(min, max);
    const short = full.startsWith("about ")
      ? `~${full.slice("about ".length)}`
      : full.startsWith("up to ")
        ? `≤${full.slice("up to ".length)}`
        : full;
    return [{ text: short, dir: "ltr" }];
  }
  if (min != null && max != null && min > 0 && max > min) {
    const stated = statedBudgetAmount(min, max);
    if (stated != null) return [{ text: "حوالي " }, ...compactArabicAmount(stated)];
    const a = magnitude(min);
    const b = magnitude(max);
    if (a.scale === b.scale) {
      const unit = a.scale === "m" ? `${NBSP}مليون` : a.scale === "k" ? `${NBSP}ألف` : `${NBSP}درهم`;
      return [
        { text: `${a.n}–${b.n}`, dir: "ltr" },
        { text: unit },
      ];
    }
    return [...compactArabicAmount(min), { text: "–", dir: "ltr" }, ...compactArabicAmount(max)];
  }
  if (max != null && (min == null || min === 0)) return [{ text: "حتى " }, ...compactArabicAmount(max)];
  if (min != null && max == null) return [...compactArabicAmount(min), { text: "+" }];
  if (max != null) return compactArabicAmount(max);
  return [{ text: "—" }];
}

export function areaParts(area: string, locale: Locale): TextPart[] {
  if (locale === "ar") {
    const mapped = AREA_AR[area];
    if (mapped) return [{ text: mapped }];
    return [{ text: area, dir: "ltr" }];
  }
  return [{ text: area, dir: "ltr" }];
}

export function bedroomParts(count: number, locale: Locale): TextPart[] {
  if (locale === "en") return [{ text: count === 0 ? "Studio" : `${count}BR`, dir: "ltr" }];
  if (count === 0) return [{ text: "استوديو" }];
  if (count === 1) return [{ text: "غرفة" }];
  if (count === 2) return [{ text: "غرفتين" }];
  return [
    { text: String(count), dir: "ltr" },
    { text: " غرف" },
  ];
}

function intentWord(q: Qualification, locale: Locale): string | null {
  const invest = q.purpose === "invest" && q.intent !== "rent";
  if (locale === "ar") {
    if (invest) return "استثمار";
    if (q.intent === "buy") return "شراء";
    if (q.intent === "rent") return "إيجار";
    return null;
  }
  if (invest) return "Invest";
  if (q.intent === "buy") return "Buy";
  if (q.intent === "rent") return "Rent";
  return null;
}

/** "Rent · Studio Business Bay · ~AED 75k" / "إيجار · استوديو الخليج التجاري · حوالي 75 ألف". */
export function needParts(q: Qualification, locale: Locale): TextPart[] {
  const beds = q.bedrooms == null ? [] : bedroomParts(q.bedrooms, locale);
  const area = q.area ? areaParts(q.area, locale) : [];
  const budget = q.budgetMinAed == null && q.budgetMaxAed == null ? [] : budgetNeedParts(q.budgetMinAed, q.budgetMaxAed, locale);
  const intent = intentWord(q, locale);
  const place: TextPart[] = [];
  if (beds.length) place.push(...beds);
  if (beds.length && area.length) place.push({ text: " " });
  if (area.length) place.push(...area);
  if (locale === "en") {
    const line = [intent, place.map((part) => part.text).join(""), budget[0]?.text].filter(Boolean).join(" · ");
    return line ? [{ text: line, dir: "ltr" }] : [];
  }
  const chunks: TextPart[][] = [];
  if (intent) chunks.push([{ text: intent }]);
  if (place.length) chunks.push(place);
  if (budget.length) chunks.push(budget);
  return chunks.flatMap((chunk, index) => (index === 0 ? chunk : [{ text: " · " }, ...chunk]));
}

function timelineParts(timeline: string): TextPart[] {
  switch (timeline) {
    case "this_month":
      return [{ text: "هذا الشهر" }];
    case "1_3_months":
      return [
        { text: "1–3", dir: "ltr" },
        { text: " أشهر" },
      ];
    case "3_6_months":
      return [
        { text: "3–6", dir: "ltr" },
        { text: " أشهر" },
      ];
    case "browsing":
      return [{ text: "يتصفّح" }];
    default:
      return [{ text: timeline, dir: /[A-Za-z]/.test(timeline) ? "ltr" : undefined }];
  }
}

export function summaryParts(q: Qualification, handoff: string | null): TextPart[] {
  const bits: TextPart[][] = [];
  bits.push([
    {
      text: q.intent === "buy" ? "يريد الشراء" : q.intent === "rent" ? "يريد الإيجار" : "النية غير مذكورة",
    },
  ]);
  if (q.area) bits.push([{ text: "في " }, ...areaParts(q.area, "ar")]);
  if (q.bedrooms != null) bits.push(bedroomParts(q.bedrooms, "ar"));
  if (q.budgetMinAed != null || q.budgetMaxAed != null) {
    bits.push([{ text: "الميزانية " }, ...budgetParts(q.budgetMinAed, q.budgetMaxAed, "ar")]);
  }
  if (q.timeline) bits.push(timelineParts(q.timeline));
  if (q.financing === "cash") bits.push([{ text: "كاش" }]);
  if (q.financing === "mortgage") bits.push([{ text: "تمويل" }]);
  if (q.purpose === "live") bits.push([{ text: "للسكن" }]);
  if (q.purpose === "invest") bits.push([{ text: "كاستثمار" }]);
  const body = bits.flatMap((bit, index) => (index === 0 ? bit : [{ text: "، " }, ...bit]));
  body.push({ text: "." });
  if (handoff) {
    const label = HANDOFF_AR[handoff];
    body.push({ text: " الإحالة: " }, label ? { text: label } : { text: handoff, dir: "ltr" });
  }
  return body;
}

export function listingTitleParts(bedrooms: number, building: string, locale: Locale): TextPart[] {
  if (locale === "en") {
    const beds = bedrooms === 0 ? "Studio" : `${bedrooms}BR`;
    return [{ text: `${beds}, ${building}`, dir: "ltr" }];
  }
  return [...bedroomParts(bedrooms, "ar"), { text: "، " }, { text: building, dir: "ltr" }];
}

export function listingMetaParts(ref: string, sqft: number, priceAed: number, locale: Locale): TextPart[] {
  const size = sqft.toLocaleString("en-US");
  if (locale === "en") return [{ text: `${ref} · ${size} sq ft · ${formatPriceShort(priceAed)}`, dir: "ltr" }];
  return [
    { text: ref, dir: "ltr" },
    { text: " · " },
    { text: size, dir: "ltr" },
    { text: " قدم مربع" },
  ];
}

/** Price on its own line so a separator cannot sit at the end of the line above. */
export function listingPriceParts(priceAed: number): TextPart[] {
  return arabicAmountParts(priceAed).map((part) => ({ ...part, nowrap: true }));
}

export function sourceLabel(channel: string, locale: Locale): { text: string; latin: boolean } {
  if (channel === "whatsapp") return locale === "ar" ? { text: "واتساب", latin: false } : { text: "WA", latin: true };
  if (channel === "simulator") return locale === "ar" ? { text: "محاكاة", latin: false } : { text: "SIM", latin: true };
  if (channel === "property_finder") return { text: "PF", latin: true };
  if (channel === "bayut") return { text: "Bayut", latin: true };
  if (channel === "dubizzle") return { text: "Dubizzle", latin: true };
  if (channel === "unknown") return locale === "ar" ? { text: "بوابة", latin: false } : { text: "Portal", latin: true };
  return { text: channel.slice(0, 8).toUpperCase(), latin: true };
}

function renderPart(part: TextPart, key: number) {
  return part.dir === "ltr" ? (
    <bdi key={key} dir="ltr">
      {part.text}
    </bdi>
  ) : (
    <span key={key}>{part.text}</span>
  );
}

export function TextParts({ parts, className, dir }: { parts: TextPart[]; className?: string; dir?: "ltr" | "rtl" }) {
  const nodes: ReactNode[] = [];
  let index = 0;
  while (index < parts.length) {
    if (!parts[index].nowrap) {
      nodes.push(renderPart(parts[index], index));
      index += 1;
      continue;
    }
    const start = index;
    const group: TextPart[] = [];
    while (index < parts.length && parts[index].nowrap) group.push(parts[index++]);
    nodes.push(
      <span key={start} className="whitespace-nowrap">
        {group.map((part, offset) => renderPart(part, start + offset))}
      </span>,
    );
  }
  return (
    <span className={className} dir={dir}>
      {nodes}
    </span>
  );
}
