"use client";

import { useState } from "react";
import { usePoll } from "@/lib/use-poll";
import { copy } from "@/lib/i18n";
import { usePrefs } from "./preferences";
import { inputClass, labelClass } from "./ui";

interface Ledger {
  month: string;
  byCategory: Record<string, { count: number; usd: number }>;
  freeServiceMessages: number;
  metaUsd: number;
  metaAed: number;
  estimatedUsd: number;
  llm: { byModel: Array<{ model: string; inputTokens: number; outputTokens: number; usd: number }>; inputTokens: number; outputTokens: number; usd: number };
  transcribeSeconds: number;
  transcribeUsd: number;
  conversations: number;
  costPerLeadUsd: number;
  costPerLeadAed: number;
  llmMonthlyCapUsd: number | null;
}

export function CostsBoard() {
  const { locale } = usePrefs();
  const t = copy(locale);
  const [month, setMonth] = useState("");
  const path = `/api/desk/costs${month ? `?month=${month}` : ""}`;
  const { data } = usePoll<Ledger>(path, 5000);
  if (!data) {
    return (
      <div className="h-full p-6" aria-busy="true">
        <p className="sb-label">{t.loading}</p>
      </div>
    );
  }
  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <article className="overflow-hidden rounded-2xl border border-border shadow-sm bg-surface">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-6 py-5">
          <div>
            <h1 className="text-[32px] font-semibold tracking-tight">{t.costsTitle}</h1>
            <p className="text-sm text-text-muted">{t.costsHelp}</p>
          </div>
          <label className={labelClass}>
            {t.month}
            <input className={`${inputClass} mt-1`} type="month" value={month || data.month} onChange={(event) => setMonth(event.target.value)} />
          </label>
        </header>
        <div className="grid gap-3 p-6 md:grid-cols-4">
          <Stat label={t.metaUsd} value={money(data.metaUsd, "USD")} />
          <Stat label={t.metaAed} value={money(data.metaAed, "AED")} />
          <Stat label={t.freeService} value={String(data.freeServiceMessages)} />
          <Stat label={t.costPerConversation} value={money(data.costPerLeadAed, "AED")} />
          <Stat label={t.llmUsd} value={money(data.llm.usd, "USD")} />
          <Stat label={t.llmCap} value={data.llmMonthlyCapUsd == null ? "—" : money(data.llmMonthlyCapUsd, "USD")} />
          <Stat label={t.transcribe} value={`${Math.round(data.transcribeSeconds)}s`} />
          <Stat label={t.simulatorEstimate} value={money(data.estimatedUsd, "USD")} />
        </div>
        <div className="grid gap-8 px-6 pb-6 lg:grid-cols-2">
          <div>
            <h2 className="border-b border-border pb-1 font-semibold">{t.byCategory}</h2>
            <ul className="mt-2 text-sm">
              {Object.entries(data.byCategory).map(([category, bucket]) => (
                <li key={category} className="flex justify-between border-b border-border py-1">
                  <span>{category}</span>
                  <b className="font-mono tabular-nums">
                    {bucket.count} · {money(bucket.usd, "USD")}
                  </b>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="border-b border-border pb-1 font-semibold">{t.byModel}</h2>
            <ul className="mt-2 text-sm">
              {data.llm.byModel.map((model) => (
                <li key={model.model} className="flex justify-between border-b border-border py-1">
                  <span>{model.model}</span>
                  <b className="font-mono tabular-nums">
                    {model.inputTokens}/{model.outputTokens} · {money(model.usd, "USD")}
                  </b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </article>
    </div>
  );
}

function money(amount: number, currency: string): string {
  return `${currency} ${amount.toFixed(2)}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border shadow-sm bg-bg p-3">
      <div className="sb-label">{label}</div>
      <div className="mt-1 font-mono text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}
