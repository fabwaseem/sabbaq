"use client";

import type { ReactNode } from "react";
import type { Qualification } from "@/lib/types";
import { areaParts, bedroomParts, budgetParts, TextParts } from "@/lib/display";
import { copy } from "@/lib/i18n";
import { usePrefs } from "../preferences";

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
  const budget =
    q.budgetMinAed == null && q.budgetMaxAed == null ? null : budgetParts(q.budgetMinAed, q.budgetMaxAed, locale);
  const area = q.area ? areaParts(q.area, locale) : null;
  const beds = q.bedrooms == null ? null : bedroomParts(q.bedrooms, locale);
  const rows: Array<[string, ReactNode]> = [
    [t.intent, intent || t.none],
    [t.budget, budget ? <TextParts parts={budget} /> : t.none],
    [t.area, area ? <TextParts parts={area} /> : t.none],
    [t.bedrooms, beds ? <TextParts parts={beds} /> : t.none],
    [t.timeline, timeline],
    [t.financing, q.financing === "cash" ? t.cash : q.financing === "mortgage" ? t.mortgage : t.none],
    [t.language, language === "ar" ? t.arabic : language === "en" ? t.english : t.none],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-2 text-[13px]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-text-muted">{label}</dt>
          <dd className="text-end font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

