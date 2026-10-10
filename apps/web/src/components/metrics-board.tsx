"use client";

import { useEffect, useState } from "react";
import { deskSend, usePoll } from "@/lib/use-poll";
import type { Settings } from "@/lib/types";
import { copy, statusText } from "@/lib/i18n";
import { formatSpeed } from "@/lib/sla";
import { formatMoney } from "@/lib/utils";
import { useProductMode } from "./product-mode";
import { usePrefs } from "./preferences";
import { btnSecondary, inputClass, labelClass } from "./ui";

interface Metrics {
  before: {
    costPerLeadAed: number | null;
  };
  after: {
    leads: number;
    replied: number;
    leaked: number;
    leakagePct: number;
    medianFirstReplyMs: number | null;
    medianIsUnanswered: boolean;
    answeredUnderFiveMinPct: number;
    viewingsBooked: number;
    byStatus: Record<string, number>;
    leakageAed: number | null;
    leadsPerMonth: number;
  };
  inputsProvided: boolean;
  recoveredAed: number | null;
  recoveredPer: "month";
  applied: {
    from: string | null;
    to: string | null;
  };
  outcomes?: {
    viewingsRequested: number;
    viewingsConfirmed: number;
    slaAlerts: number;
    medianPickupMs: number | null;
    handoffReasons: Record<string, number>;
    agents: Array<{
      agentId: string;
      agentName: string;
      leads: number;
      medianPickupMs: number | null;
      viewingsConfirmed: number;
      slaAlerts: number;
    }>;
    days: Array<{ day: string; leads: number; viewingsConfirmed: number; slaAlerts: number }>;
  };
}

const STATUS_RANK = ["new", "qualifying", "qualified", "handed_off", "viewing_booked", "lost"];

export function MetricsBoard() {
  const { locale } = usePrefs();
  const product = useProductMode();
  const t = copy(locale);
  const [filters, setFilters] = useState({ from: "", to: "", phase: "", channel: "" });
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.phase) params.set("phase", filters.phase);
  if (filters.channel) params.set("channel", filters.channel);
  const query = params.toString();
  const { data } = usePoll<Metrics>(`/api/desk/metrics${query ? `?${query}` : ""}`, 2000);
  const settings = usePoll<Settings>("/api/desk/settings", 8000);
  const [cost, setCost] = useState("");
  const [costReady, setCostReady] = useState(false);

  useEffect(() => {
    if (!data || costReady) return;
    setCost(data.before.costPerLeadAed == null ? "" : String(data.before.costPerLeadAed));
    setCostReady(true);
  }, [data, costReady]);

  async function saveCost() {
    const trimmed = cost.trim();
    const value = trimmed === "" ? null : Number(trimmed);
    if (value != null && (!Number.isFinite(value) || value < 0)) return;
    await deskSend("/api/desk/settings", "PUT", { beforeCostPerLeadAed: value });
  }

  if (!data) {
    return (
      <div className="h-full p-6" aria-busy="true">
        <div className="h-8 w-64 animate-pulse rounded bg-surface-sunken" />
        <p className="sb-label mt-4">{t.loading}</p>
      </div>
    );
  }

  const range = rangeText(filters.from, filters.to, t.allDates);
  const median = data.after.medianIsUnanswered
    ? t.medianUnanswered
    : data.after.medianFirstReplyMs == null
      ? "—"
      : formatSpeed(data.after.medianFirstReplyMs, locale);
  const aed = data.inputsProvided && data.after.leakageAed != null ? formatMoney(data.after.leakageAed) : t.notProvided;
  const recovered = data.recoveredAed != null ? formatMoney(data.recoveredAed) : t.notProvided;

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <article className="overflow-hidden rounded-2xl border border-border shadow-sm bg-surface">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="min-w-0">
            <h1 className="text-[32px] font-semibold tracking-tight">{t.leakTitle}</h1>
            <p className="text-sm text-text-muted">{t.leakageHelp}</p>
          </div>
          <a className={`${btnSecondary} shrink-0`} href={`/api/desk/metrics/export${query ? `?${query}` : ""}`}>
            {t.downloadReport}
          </a>
        </header>
        <div className="grid gap-3 px-6 py-4 sm:grid-cols-2 lg:grid-cols-4">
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
            {t.phase}
            <select className={`${inputClass} mt-1`} value={filters.phase} onChange={(event) => setFilters({ ...filters, phase: event.target.value })}>
              <option value="">{t.all}</option>
              <option value="shadow">{t.shadowPhase}</option>
              <option value="live">{t.livePhase}</option>
            </select>
          </label>
          <label className={labelClass}>
            {t.channel}
            <select className={`${inputClass} mt-1`} value={filters.channel} onChange={(event) => setFilters({ ...filters, channel: event.target.value })}>
              <option value="">{t.serverDefault}</option>
              <option value="all">{t.all}</option>
              <option value="whatsapp">{t.whatsapp}</option>
              {product ? null : <option value="simulator">{t.simulator}</option>}
            </select>
          </label>
        </div>
        <p className="px-6 pb-4 text-sm text-text-muted">
          {t.dateRange}{" "}
          <bdi dir="ltr" className="font-mono text-text">
            {range}
          </bdi>
        </p>
        <div className="grid gap-3 px-6 pb-6 md:grid-cols-2 xl:grid-cols-3">
          <Kpi label={t.leads} value={String(data.after.leads)} />
          <Kpi label={t.replied} value={String(data.after.replied)} />
          <Kpi label={t.leaked} value={String(data.after.leaked)} detail={t.leakedHelp} tone="danger" />
          <Kpi label={t.median} value={median} />
          <Kpi label={t.underFive} value={`${Math.round(data.after.answeredUnderFiveMinPct)}%`} />
          <Kpi label={t.aedAtRisk} value={aed} detail={data.inputsProvided ? undefined : t.notProvided} tone={data.inputsProvided ? "signal" : undefined} />
          <Kpi label={t.recovered} value={recovered} tone={data.recoveredAed != null ? "signal" : undefined} />
        </div>
        <div className="grid gap-4 border-t border-border px-6 py-5 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
          <label className={labelClass}>
            {t.dealValue}
            <input
              className={`${inputClass} mt-1 font-mono tabular-nums`}
              dir="ltr"
              inputMode="decimal"
              type="number"
              min={0}
              value={cost}
              placeholder={t.notProvided}
              onChange={(event) => setCost(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="max-w-xl text-sm text-text-muted">{t.dealValueHelp}</p>
            <button type="button" className={btnSecondary} onClick={() => void saveCost()}>
              {t.saveCost}
            </button>
          </div>
        </div>
        <div className="border-t border-border px-6 py-5">
          <h2 className="border-b border-border pb-1 font-semibold">{t.byStatus}</h2>
          <ul className="mt-2 text-sm">
            {Object.entries(data.after.byStatus)
              .sort(([a], [b]) => rank(a) - rank(b))
              .map(([status, count]) => (
                <li key={status} className="flex justify-between gap-3 border-b border-border py-1">
                  <span>{statusText(status, locale)}</span>
                  <b className="font-mono tabular-nums">{count}</b>
                </li>
              ))}
            {Object.keys(data.after.byStatus).length === 0 ? <li className="text-text-muted">{t.noLeads}</li> : null}
          </ul>
        </div>
      </article>
      {data.outcomes ? (
        <article className="mt-4 overflow-hidden rounded-2xl border border-border shadow-sm bg-surface">
          <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-6 py-5">
            <div>
              <h2 className="text-xl font-semibold">{t.outcomes}</h2>
              <p className="text-sm text-text-muted">{t.testExcluded}</p>
            </div>
            {(settings.data?.reportRecipients ?? []).length ? (
              <p className="text-end text-xs text-text-muted">
                {(settings.data?.reportRecipients ?? []).map((recipient) => `${recipient.name} ${recipient.time}`).join(" · ")}
              </p>
            ) : null}
          </header>
          <div className="grid gap-3 px-6 py-4 md:grid-cols-4">
            <Kpi label={t.pickup} value={data.outcomes.medianPickupMs == null ? "—" : formatSpeed(data.outcomes.medianPickupMs, locale)} />
            <Kpi label={t.slaAlerts} value={String(data.outcomes.slaAlerts)} />
            <Kpi label={t.viewingsRequested} value={String(data.outcomes.viewingsRequested)} />
            <Kpi label={t.viewingsConfirmed} value={String(data.outcomes.viewingsConfirmed)} />
          </div>
          <div className="grid gap-8 px-6 pb-6 lg:grid-cols-3">
            <div>
              <h3 className="border-b border-border pb-1 font-semibold">{t.handoffReasons}</h3>
              <ul className="mt-2 text-sm">
                {Object.entries(data.outcomes.handoffReasons).map(([reason, count]) => (
                  <li key={reason} className="flex justify-between gap-3 border-b border-border py-1">
                    <span>{reason.replace(/_/g, " ")}</span>
                    <b className="font-mono tabular-nums">{count}</b>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="border-b border-border pb-1 font-semibold">{t.perAgent}</h3>
              <ul className="mt-2 text-sm">
                {data.outcomes.agents.map((agent) => (
                  <li key={agent.agentId || "none"} className="flex justify-between gap-3 border-b border-border py-1">
                    <span className="min-w-0 truncate">{agent.agentName}</span>
                    <b className="font-mono tabular-nums">{agent.leads}</b>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="border-b border-border pb-1 font-semibold">{t.perDay}</h3>
              <ul className="mt-2 text-sm">
                {data.outcomes.days.map((day) => (
                  <li key={day.day} className="flex justify-between gap-3 border-b border-border py-1">
                    <span className="font-mono" dir="ltr">
                      {day.day}
                    </span>
                    <b className="font-mono tabular-nums">{day.leads}</b>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </article>
      ) : null}
    </div>
  );
}

function rangeText(from: string, to: string, all: string): string {
  if (!from && !to) return all;
  return `${from || "…"} – ${to || "…"}`;
}

function rank(status: string): number {
  const index = STATUS_RANK.indexOf(status);
  return index === -1 ? STATUS_RANK.length : index;
}

function Kpi({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: "danger" | "signal" }) {
  const color = tone === "danger" ? "text-danger" : tone === "signal" ? "text-accent-text" : "text-text";
  return (
    <div className="rounded-2xl border border-border shadow-sm bg-bg p-3">
      <div className="sb-label">{label}</div>
      <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${color}`}>
        <bdi dir="ltr">{value}</bdi>
      </div>
      {detail && detail !== value ? <p className="mt-1 text-xs text-text-muted">{detail}</p> : null}
    </div>
  );
}
