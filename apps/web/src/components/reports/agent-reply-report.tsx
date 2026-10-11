"use client";

import { useState } from "react";
import { canPerform } from "@sabbaq/core";
import { usePoll } from "@/lib/use-poll";
import { copy } from "@/lib/i18n";
import { formatSpeed } from "@/lib/sla";
import { useProductMode } from "../product-mode";
import { usePrefs } from "../preferences";
import { btnSecondary, inputClass, labelClass } from "../ui";

interface ReplyRow {
  agentId: string;
  agentName: string;
  leads: number;
  replied: number;
  clocked: number;
  medianFirstReplyMs: number | null;
  p90FirstReplyMs: number | null;
  underFiveMinPct: number | null;
  withinFourHoursPct: number | null;
  responseRatePct: number | null;
}

interface AgentReplyReport {
  source: string;
  note: string;
  agents: ReplyRow[];
  totals: ReplyRow;
}

interface DeskSession {
  superadmin?: boolean;
  role?: string;
}

const SOURCES = ["", "whatsapp", "property_finder", "bayut", "dubizzle"] as const;

export function AgentReplyBoard() {
  const { locale } = usePrefs();
  const product = useProductMode();
  const t = copy(locale);
  const session = usePoll<DeskSession>(product ? "/api/desk/session" : null, 30000);
  const allowed = !product || (session.data != null && canPerform(session.data, "settings"));
  const [filters, setFilters] = useState({ from: "", to: "", source: "" });
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.source) params.set("source", filters.source);
  const query = params.toString();
  const ready = !product || session.data != null;
  const { data, error } = usePoll<AgentReplyReport>(ready && allowed ? `/api/desk/reports/agents${query ? `?${query}` : ""}` : null, 8000);

  if (product && !session.data) {
    return (
      <div className="h-full p-6" aria-busy="true">
        <div className="h-8 w-64 animate-pulse rounded bg-surface-sunken" />
        <p className="sb-label mt-4">{t.loading}</p>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="h-full p-6">
        <h1 className="text-[32px] font-semibold tracking-tight">{t.agentReply}</h1>
        <p className="mt-2 text-sm text-text-muted">{t.agentReplyDenied}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="h-full p-6" aria-busy="true">
        <div className="h-8 w-64 animate-pulse rounded bg-surface-sunken" />
        <p className="sb-label mt-4">{error || t.loading}</p>
      </div>
    );
  }

  const csv = `/api/desk/reports/agents?${query ? `${query}&` : ""}format=csv`;
  const rows = [...data.agents, data.totals];

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <article className="overflow-hidden rounded-lg border border-border bg-surface">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="min-w-0">
            <h1 className="text-[32px] font-semibold tracking-tight">{t.agentReply}</h1>
            <p className="text-sm text-text-muted">{t.agentReplyHelp}</p>
          </div>
          <a className={`${btnSecondary} shrink-0`} href={csv}>
            {t.downloadAgentCsv}
          </a>
        </header>
        <p className="px-6 pt-4 text-sm text-text-muted">{t.agentReplyNote}</p>
        <div className="grid gap-3 px-6 py-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className={labelClass}>
            {t.dateFrom}
            <input
              className={`${inputClass} mt-1`}
              dir="ltr"
              type="date"
              value={filters.from}
              onChange={(event) => setFilters({ ...filters, from: event.target.value })}
            />
          </label>
          <label className={labelClass}>
            {t.dateTo}
            <input
              className={`${inputClass} mt-1`}
              dir="ltr"
              type="date"
              value={filters.to}
              onChange={(event) => setFilters({ ...filters, to: event.target.value })}
            />
          </label>
          <label className={labelClass}>
            {t.leadSource}
            <select
              className={`${inputClass} mt-1`}
              value={filters.source}
              onChange={(event) => setFilters({ ...filters, source: event.target.value })}
            >
              {SOURCES.map((source) => (
                <option key={source || "all"} value={source}>
                  {sourceLabel(source, t)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="overflow-x-auto px-6 pb-6">
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-start text-text-muted">
                <th className="border-b border-border py-2 pe-3 text-start font-medium">{t.perAgent}</th>
                <th className="border-b border-border py-2 pe-3 text-end font-medium">{t.leads}</th>
                <th className="border-b border-border py-2 pe-3 text-end font-medium">{t.median}</th>
                <th className="border-b border-border py-2 pe-3 text-end font-medium">{t.p90Reply}</th>
                <th className="border-b border-border py-2 pe-3 text-end font-medium">{t.underFive}</th>
                <th className="border-b border-border py-2 pe-3 text-end font-medium">{t.withinFourHours}</th>
                <th className="border-b border-border py-2 text-end font-medium">{t.responseRate}</th>
              </tr>
            </thead>
            <tbody>
              {data.agents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-4 text-text-muted">
                    {t.noLeads}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.agentId || (row === data.totals ? "total" : "unassigned")}>
                    <td className="border-b border-border py-2 pe-3">{agentLabel(row, data.totals, t)}</td>
                    <td className="border-b border-border py-2 pe-3 text-end font-mono tabular-nums">{row.leads}</td>
                    <td className="border-b border-border py-2 pe-3 text-end font-mono tabular-nums">{speed(row.medianFirstReplyMs, locale)}</td>
                    <td className="border-b border-border py-2 pe-3 text-end font-mono tabular-nums">{speed(row.p90FirstReplyMs, locale)}</td>
                    <td className="border-b border-border py-2 pe-3 text-end font-mono tabular-nums">{percent(row.underFiveMinPct)}</td>
                    <td className="border-b border-border py-2 pe-3 text-end font-mono tabular-nums">{percent(row.withinFourHoursPct)}</td>
                    <td className="border-b border-border py-2 text-end font-mono tabular-nums">{percent(row.responseRatePct)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </article>
    </div>
  );
}

function sourceLabel(source: string, t: ReturnType<typeof copy>): string {
  if (source === "whatsapp") return t.sourceWhatsapp;
  if (source === "property_finder") return t.sourcePropertyFinder;
  if (source === "bayut") return t.sourceBayut;
  if (source === "dubizzle") return t.sourceDubizzle;
  return t.sourceAll;
}

function agentLabel(row: ReplyRow, totals: ReplyRow, t: ReturnType<typeof copy>): string {
  if (row === totals) return t.reportTotal;
  if (!row.agentId) return t.unassigned;
  return row.agentName;
}

function speed(ms: number | null, locale: "en" | "ar"): string {
  if (ms == null) return "—";
  return formatSpeed(ms, locale);
}

function percent(value: number | null): string {
  if (value == null) return "—";
  return `${Math.round(value)}%`;
}
