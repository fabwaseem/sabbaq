import type { Qualification } from "@/lib/types";
import { budgetLabel } from "@/lib/utils";

const TIMELINE: Record<string, string> = {
  this_month: "This month",
  "1_3_months": "1–3 months",
  "3_6_months": "3–6 months",
  browsing: "Just looking",
};

export function QualifyGrid({ q }: { q: Qualification }) {
  const rows = [
    ["Buy or rent", q.intent === "buy" ? "Buy" : q.intent === "rent" ? "Rent" : "—"],
    ["Budget", budgetLabel(q.budgetMinAed, q.budgetMaxAed)],
    ["Area", q.area ?? "—"],
    ["Bedrooms", q.bedrooms === 0 ? "Studio" : q.bedrooms != null ? String(q.bedrooms) : "—"],
    ["Timeline", q.timeline ? TIMELINE[q.timeline] ?? q.timeline : "—"],
    ["Cash or mortgage", q.financing === "cash" ? "Cash" : q.financing === "mortgage" ? "Mortgage" : "—"],
    ["Live or invest", q.purpose === "live" ? "To live in" : q.purpose === "invest" ? "Investment" : "—"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-[11px] uppercase tracking-wide text-slate-500">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
