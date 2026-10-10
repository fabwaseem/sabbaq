"use client";

import { useEffect, useState } from "react";
import { usePoll } from "@/lib/use-poll";
import { copy } from "@/lib/i18n";
import { formatSpeed } from "@/lib/sla";
import { usePrefs } from "./preferences";
import { btnSecondary, inputClass, labelClass } from "./ui";

interface ReportCount {
  numerator: number;
  denominator: number;
}

interface WeeklyReport {
  week: string;
  from: string;
  to: string;
  shadowMode: boolean;
  speedLabel: string;
  leads: ReportCount;
  afterHoursLeads: ReportCount;
  replied: ReportCount;
  medianFirstReply: { numerator: number | null; denominator: number; unanswered: boolean };
  underFiveMin: ReportCount;
  underFiveMinPct: number;
  qualified: ReportCount;
  viewingsRequested: ReportCount;
  viewingsConfirmed: ReportCount;
  handoffs: ReportCount;
  optedOut: ReportCount;
  leaked: ReportCount;
  leakagePct: number;
  conversationsThisMonth: number;
}

export function WeeklyReportBoard() {
  const { locale } = usePrefs();
  const t = copy(locale);
  const [week, setWeek] = useState("");
  const query = week ? `?week=${encodeURIComponent(week)}` : "";
  const { data, error } = usePoll<WeeklyReport>(`/api/desk/reports/weekly${query}`, 8000);

  useEffect(() => {
    if (data?.week && !week) setWeek(data.week);
  }, [data, week]);

  if (!data) {
    return (
      <div className="h-full p-6" aria-busy="true">
        <div className="h-8 w-64 animate-pulse rounded bg-surface-sunken" />
        <p className="sb-label mt-4">{error || t.loading}</p>
      </div>
    );
  }

  const speedName = data.speedLabel === "time to approved reply" ? t.timeToApprovedReply : t.medianFirstReply;
  const speed = data.medianFirstReply.unanswered
    ? t.medianUnanswered
    : data.medianFirstReply.numerator == null
      ? "—"
      : formatSpeed(data.medianFirstReply.numerator, locale);
  const csv = `/api/desk/reports/weekly?week=${encodeURIComponent(data.week)}&format=csv`;

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <article className="overflow-hidden rounded-2xl border border-border shadow-sm bg-surface">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="min-w-0">
            <h1 className="text-[32px] font-semibold tracking-tight">{t.weeklyReport}</h1>
            <p className="text-sm text-text-muted">{t.weeklyReportHelp}</p>
          </div>
          <a className={`${btnSecondary} shrink-0`} href={csv}>
            {t.downloadWeeklyCsv}
          </a>
        </header>
        <div className="grid gap-3 px-6 py-4 sm:grid-cols-2">
          <label className={labelClass}>
            {t.week}
            <input
              className={`${inputClass} mt-1`}
              dir="ltr"
              type="week"
              value={week}
              onChange={(event) => setWeek(event.target.value)}
            />
          </label>
          <p className="self-end pb-2 text-sm text-text-muted">
            <bdi dir="ltr" className="font-mono text-text">
              {data.week}
            </bdi>
          </p>
        </div>
        <div className="grid gap-3 px-6 pb-6 md:grid-cols-2 xl:grid-cols-3">
          <Figure label={t.leads} figure={data.leads} />
          <Figure label={t.afterHoursLeads} figure={data.afterHoursLeads} />
          <Figure label={t.replied} figure={data.replied} />
          <Figure
            label={speedName}
            value={speed}
            detail={`${data.medianFirstReply.denominator} ${t.leads.toLowerCase()}`}
          />
          <Figure
            label={t.underFive}
            value={`${Math.round(data.underFiveMinPct)}%`}
            figure={data.underFiveMin}
          />
          <Figure label={t.qualifiedLeads} figure={data.qualified} />
          <Figure label={t.viewingsRequested} figure={data.viewingsRequested} />
          <Figure label={t.viewingsConfirmed} figure={data.viewingsConfirmed} />
          <Figure label={t.handoffs} figure={data.handoffs} />
          <Figure label={t.optedOut} figure={data.optedOut} />
          <Figure label={t.leaked} value={`${Math.round(data.leakagePct)}%`} figure={data.leaked} tone="danger" />
          <Figure
            label={t.conversationsThisMonth}
            value={String(data.conversationsThisMonth)}
            detail={t.conversationsThisMonthHelp}
          />
        </div>
      </article>
    </div>
  );
}

function Figure({
  label,
  figure,
  value,
  detail,
  tone,
}: {
  label: string;
  figure?: ReportCount;
  value?: string;
  detail?: string;
  tone?: "danger";
}) {
  const shown = value ?? (figure ? String(figure.numerator) : "—");
  const ratio = figure ? `${figure.numerator} / ${figure.denominator}` : null;
  const color = tone === "danger" ? "text-danger" : "text-text";
  return (
    <div className="rounded-2xl border border-border shadow-sm bg-bg p-3">
      <div className="sb-label">{label}</div>
      <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${color}`}>
        <bdi dir="ltr">{shown}</bdi>
      </div>
      {ratio && ratio !== shown ? (
        <p className="mt-1 font-mono text-xs tabular-nums text-text-muted">
          <bdi dir="ltr">{ratio}</bdi>
        </p>
      ) : null}
      {detail ? <p className="mt-1 text-xs text-text-muted">{detail}</p> : null}
    </div>
  );
}
