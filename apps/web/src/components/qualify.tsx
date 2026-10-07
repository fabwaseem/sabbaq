"use client";

import type { Qualification } from "@/lib/types";
import { copy } from "@/lib/i18n";
import { usePrefs } from "./preferences";

const TIMELINE_KEY = {
  this_month: "thisMonth",
  "1_3_months": "months1",
  "3_6_months": "months3",
  browsing: "justLooking",
} as const;

export function QualifyGrid({ q, language }: { q: Qualification; language?: string }) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const intent = [
    q.intent === "buy" ? t.buy : q.intent === "rent" ? t.rent : null,
    q.purpose === "live" ? t.liveIn : q.purpose === "invest" ? t.invest : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const timelineKey = q.timeline ? TIMELINE_KEY[q.timeline as keyof typeof TIMELINE_KEY] : undefined;
  const timeline = timelineKey ? t[timelineKey] : q.timeline || t.none;
  const rows: Array<[string, string, boolean]> = [
    [t.intent, intent || t.none, false],
    [t.budget, budget(q.budgetMinAed, q.budgetMaxAed), true],
    [t.area, q.area ?? t.none, /[A-Za-z]/.test(q.area ?? "")],
    [t.bedrooms, q.bedrooms === 0 ? t.studio : q.bedrooms != null ? String(q.bedrooms) : t.none, q.bedrooms != null],
    [t.timeline, timeline, false],
    [t.financing, q.financing === "cash" ? t.cash : q.financing === "mortgage" ? t.mortgage : t.none, false],
    [t.language, language === "ar" ? t.arabic : language === "en" ? t.english : t.none, false],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-2 text-[13px]">
      {rows.map(([label, value, ltr]) => (
        <div key={label} className="contents">
          <dt className="text-text-muted">{label}</dt>
          <dd className="text-end font-medium" dir={ltr ? "ltr" : undefined} lang={ltr ? "en" : undefined}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function budget(min: number | null, max: number | null): string {
  const short = (value: number) => {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
    if (value >= 1000) return `${Math.round(value / 1000)}K`;
    return String(value);
  };
  if (min == null && max == null) return "—";
  if (min != null && max != null && min !== max) return `AED ${short(min)}–${short(max)}`;
  return `AED ${short((max ?? min) as number)}`;
}
