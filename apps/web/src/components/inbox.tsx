"use client";

import { paragraphDirection } from "@awwal/core/bidi";
import { Filter } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { usePoll } from "@/lib/use-poll";
import type { ConversationSummary, Qualification } from "@/lib/types";
import { copy, wasBefore } from "@/lib/i18n";
import { formatClock, slaOf, slaRank } from "@/lib/sla";
import { cn } from "@/lib/utils";
import { leadInitials } from "@/lib/assistant";
import { usePrefs } from "./preferences";
import { useDeskQuery } from "./shell";
import { LangChip, ReplyBadge, SlaBadge, SourceChip, StatusBadge } from "./badges";
import { Seal } from "./logo";
import { btnSecondary, btnSm } from "./ui";

interface Metrics {
  before: { medianMinutes: number; unansweredPct: number };
  after: {
    leads: number;
    medianFirstReplyMs: number | null;
    noReplyPct: number;
    answeredUnderFiveMinPct: number;
    viewingsBooked: number;
  };
}

type Tab = "all" | "needs" | "risk" | "booked";

export function Inbox() {
  const { locale } = usePrefs();
  const t = copy(locale);
  const { q } = useDeskQuery();
  const search = useSearchParams();
  const router = useRouter();
  const { data, error, fetchedAt } = usePoll<ConversationSummary[]>("/api/desk/conversations", 1500);
  const metrics = usePoll<Metrics>("/api/desk/metrics", 4000);
  const settings = usePoll<{ slaMinutes: number; shadowMode: boolean; brokerageName: string }>("/api/desk/settings", 4000);
  const [tab, setTab] = useState<Tab>(search.get("tab") === "booked" ? "booked" : "all");
  const [lang, setLang] = useState<"any" | "en" | "ar">("any");
  const [filterOpen, setFilterOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (search.get("tab") === "booked") setTab("booked");
  }, [search]);

  const slaMinutes = settings.data?.slaMinutes ?? 10;
  const shadow = settings.data?.shadowMode ?? false;
  const rows = data ?? [];

  const decorated = useMemo(() => {
    return rows
      .map((lead) => {
        const sla = slaOf({ ...lead, slaMinutes, shadowMode: shadow });
        if (sla.state === "live" || sla.state === "at-risk" || sla.state === "on-track" || sla.state === "breached") {
          if (sla.state !== "breached" && sla.ms != null && (sla.state === "live" || sla.state === "at-risk" || sla.state === "on-track")) {
            // keep ticking clocks stable by recomputing live/at-risk from waiting outside memo when now changes
          }
        }
        return { lead, sla };
      })
      .sort((a, b) => slaRank(a.sla.state) - slaRank(b.sla.state) || +new Date(b.lead.updatedAt) - +new Date(a.lead.updatedAt));
  }, [rows, slaMinutes, shadow]);

  const ticking = decorated.map(({ lead }) => ({
    lead,
    sla: slaOf({ ...lead, slaMinutes, shadowMode: shadow }),
  }));

  const filtered = ticking.filter(({ lead, sla }) => {
    if (tab === "needs" && !needsAgent(lead)) return false;
    if (tab === "risk" && sla.state !== "at-risk" && sla.state !== "breached") return false;
    if (tab === "booked" && lead.status !== "viewing_booked" && lead.viewing?.status !== "confirmed") return false;
    if (lang !== "any" && lead.language !== lang) return false;
    const blob = `${lead.leadName ?? ""} ${lead.leadPhone} ${lead.lastMessage?.body ?? ""} ${lead.qualification.area ?? ""}`.toLowerCase();
    if (q.trim() && !blob.includes(q.trim().toLowerCase())) return false;
    return true;
  });

  const counts = {
    all: ticking.length,
    needs: ticking.filter(({ lead }) => !lead.agent || (lead.status === "handed_off" && !lead.agentAckAt)).length,
    risk: ticking.filter(({ sla }) => sla.state === "at-risk" || sla.state === "breached").length,
    booked: ticking.filter(({ lead }) => lead.status === "viewing_booked" || lead.viewing?.status === "confirmed").length,
  };

  const channelMix = Object.entries(
    ticking.reduce<Record<string, number>>((acc, { lead }) => {
      const key = sourceOf(lead.channel);
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {}),
  )
    .map(([key, count]) => `${key} ${count}`)
    .join(" · ");

  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-5 sm:p-6">
      <KpiRow metrics={metrics.data} channelMix={channelMix} locale={locale} t={t} />
      <section className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <h2 className="text-[15px] font-semibold">{t.leads}</h2>
          <div className="ms-2 flex flex-wrap gap-0.5">
            {(
              [
                ["all", t.all, counts.all],
                ["needs", t.needsAgent, counts.needs],
                ["risk", t.atRisk, counts.risk],
                ["booked", t.booked, counts.booked],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  router.replace(id === "booked" ? "/?tab=booked" : "/");
                }}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[13px] text-text-muted transition duration-fast",
                  tab === id && "bg-surface-sunken font-medium text-text",
                )}
              >
                {label}
                <span className="ms-1.5 font-mono text-[11px] tabular-nums opacity-80">{count}</span>
              </button>
            ))}
          </div>
          <div className="flex-1" />
          <div className="relative">
            <button type="button" className={cn(btnSecondary, btnSm)} onClick={() => setFilterOpen((open) => !open)}>
              <Filter className="h-3.5 w-3.5" strokeWidth={1.75} />
              {t.filter}
            </button>
            {filterOpen ? (
              <div className="absolute end-0 z-10 mt-2 w-44 rounded-lg border border-border bg-surface-raised p-3 shadow-md">
                <div className="sb-label mb-2">{t.filterLanguage}</div>
                {(["any", "en", "ar"] as const).map((value) => (
                  <label key={value} className="flex items-center gap-2 py-1 text-sm">
                    <input type="radio" name="lang" checked={lang === value} onChange={() => setLang(value)} />
                    {value === "any" ? t.any : value === "en" ? t.english : t.arabic}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        {!data && !error ? <LoadingRows label={t.loading} /> : null}
        {error ? <p className="p-6 text-sm text-danger">{t.failed}</p> : null}
        {data && filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2.5 px-6 py-10 text-center">
            <Seal />
            <h3 className="text-base font-semibold">{rows.length === 0 ? t.emptyTitle : t.noLeads}</h3>
            <p className="max-w-xs text-[13.5px] text-text-muted">{t.emptyBody}</p>
            <Link href="/simulator" className={cn(btnSecondary, "mt-1")}>
              {t.openSimulator}
            </Link>
          </div>
        ) : null}
        {filtered.length > 0 ? (
          <div className="overflow-auto">
            <table className="w-full min-w-[980px] border-collapse text-[13.5px]">
              <thead>
                <tr>
                  {[t.colLead, t.colSource, t.colNeed, t.colAgent, t.colStatus, t.colSla, t.colLast].map((heading) => (
                    <th key={heading} className="sb-label bg-surface px-4 py-2.5 text-start font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ lead, sla }, index) => {
                  const name = lead.leadName || lead.leadPhone;
                  const dir = lead.lastMessage?.body ? paragraphDirection(lead.lastMessage.body) : "ltr";
                  return (
                    <tr
                      key={lead.id}
                      onClick={() => router.push(`/leads/${lead.id}`)}
                      className={cn("cursor-pointer border-b border-border transition duration-fast", index === 0 ? "bg-accent-tint" : "hover:bg-surface-sunken")}
                    >
                      <td className={cn("px-4 py-2.5", sla.state === "breached" && "shadow-[inset_3px_0_0_var(--sb-danger)] rtl:shadow-[inset_-3px_0_0_var(--sb-danger)]")}>
                        <div className="flex items-center gap-2.5">
                          <div className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-surface-sunken text-[11px] font-semibold">
                            {leadInitials(lead.leadName, lead.leadPhone)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <b className="truncate font-medium leading-[17px]">{name}</b>
                              {lead.firstReplyMs != null ? <ReplyBadge ms={lead.firstReplyMs} label={t.repliedIn} /> : null}
                            </div>
                            <small lang="en" className="sb-phone font-mono text-[12px] text-text-muted">
                              {lead.leadPhone}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <SourceChip source={sourceOf(lead.channel)} />
                      </td>
                      <td className="px-4 py-2.5 text-[13px] text-text-muted">{needLine(lead.qualification, t)}</td>
                      <td className="px-4 py-2.5">{lead.agent?.name ?? t.none}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={lead.status} locale={locale} />
                      </td>
                      <td className="px-4 py-2.5">
                        <SlaBadge state={sla.state} ms={displayMs(sla, now, fetchedAt)} />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <LangChip language={lead.language} />
                          <span dir={dir} lang={dir === "rtl" ? "ar" : "en"} className="max-w-[230px] truncate text-[13px] text-text-muted">
                            {lead.lastMessage?.body || t.none}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function displayMs(sla: { state: string; ms: number | null }, now: number, fetchedAt: number): number | null {
  if (sla.ms == null) return null;
  const age = Math.max(0, now - fetchedAt);
  if (sla.state === "live" || sla.state === "breached") return sla.ms + age;
  if (sla.state === "at-risk" || sla.state === "on-track") return sla.ms - age;
  return sla.ms;
}

function needsAgent(lead: ConversationSummary): boolean {
  if (lead.status === "lost" || lead.status === "viewing_booked") return false;
  return !lead.agent || (lead.status === "handed_off" && !lead.agentAckAt);
}

function sourceOf(channel: string): string {
  if (channel === "whatsapp") return "WA";
  if (channel === "simulator") return "SIM";
  return channel.slice(0, 8).toUpperCase();
}

function needLine(q: Qualification, t: ReturnType<typeof copy>): string {
  const intent = q.purpose === "invest" && q.intent !== "rent" ? t.invest : q.intent === "buy" ? t.buy : q.intent === "rent" ? t.rent : null;
  const beds = q.bedrooms === 0 ? t.studio : q.bedrooms != null ? `${q.bedrooms}BR` : null;
  const budget = moneyCompact(q.budgetMaxAed ?? q.budgetMinAed);
  const parts = [intent, beds, q.area, budget].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

function moneyCompact(value: number | null): string | null {
  if (value == null) return null;
  if (value >= 1_000_000) return `AED ${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
  if (value >= 1000) return `AED ${Math.round(value / 1000)}K`;
  return `AED ${value}`;
}

function KpiRow({
  metrics,
  channelMix,
  locale,
  t,
}: {
  metrics: Metrics | null;
  channelMix: string;
  locale: "en" | "ar";
  t: ReturnType<typeof copy>;
}) {
  const afterMs = metrics?.after.medianFirstReplyMs ?? null;
  const beforeMs = metrics ? metrics.before.medianMinutes * 60_000 : null;
  const deltaMin = afterMs != null && beforeMs != null ? Math.round((beforeMs - afterMs) / 60_000) : null;
  const answered = metrics?.after.answeredUnderFiveMinPct ?? null;
  const answeredDelta = metrics ? Math.round(metrics.after.answeredUnderFiveMinPct - (100 - metrics.before.unansweredPct)) : null;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <article className="relative overflow-hidden rounded-lg border border-inverse bg-inverse p-4 text-inverse-fg">
        <div className="sb-label text-[color:color-mix(in_oklab,var(--sb-inverse-fg)_65%,transparent)]">{t.median}</div>
        <div className="mt-1 font-sans text-[30px] font-semibold leading-[34px] tracking-tight tabular-nums" dir="ltr">
          {afterMs == null ? "—" : formatClock(afterMs)}
          <small className="ms-1 text-[15px] font-medium text-[color:color-mix(in_oklab,var(--sb-inverse-fg)_65%,transparent)]">{t.min}</small>
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-[12px] text-[color:color-mix(in_oklab,var(--sb-inverse-fg)_65%,transparent)]">
          {deltaMin != null ? <Delta value={`${deltaMin > 0 ? "−" : "+"}${Math.abs(deltaMin)} ${t.min}`} up={deltaMin >= 0} /> : null}
          <span>{beforeMs != null ? wasBefore(formatClock(beforeMs), locale) : ""}</span>
        </div>
        {beforeMs != null && afterMs != null ? <Spark from={beforeMs} to={Math.max(afterMs, 1)} className="text-sb-signal" down /> : null}
      </article>
      <Kpi
        label={t.answered}
        value={answered == null ? "—" : `${Math.round(answered)}`}
        unit="%"
        delta={answeredDelta == null ? null : `${answeredDelta >= 0 ? "▲" : "▼"} ${Math.abs(answeredDelta)} pts`}
        up={answeredDelta == null ? true : answeredDelta >= 0}
        hint={t.vsBefore}
        spark={answered == null ? null : { from: Math.max(0, (answered ?? 0) - (answeredDelta ?? 0)), to: answered }}
      />
      <Kpi label={t.leads} value={metrics ? String(metrics.after.leads) : "—"} hint={channelMix || t.vsBefore} />
      <Kpi label={t.viewingsBooked} value={metrics ? String(metrics.after.viewingsBooked) : "—"} hint={t.booked} />
    </div>
  );
}

function Kpi({
  label,
  value,
  unit,
  delta,
  up = true,
  hint,
  spark,
}: {
  label: string;
  value: string;
  unit?: string;
  delta?: string | null;
  up?: boolean;
  hint?: string;
  spark?: { from: number; to: number } | null;
}) {
  return (
    <article className="relative overflow-hidden rounded-lg border border-border bg-surface p-4">
      <div className="sb-label">{label}</div>
      <div className="mt-1 text-[30px] font-semibold leading-[34px] tracking-tight tabular-nums" dir="ltr">
        {value}
        {unit ? <small className="ms-1 text-[15px] font-medium text-text-muted">{unit}</small> : null}
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-[12px] text-text-muted">
        {delta ? <Delta value={delta} up={up} /> : null}
        {hint ? <span className="truncate">{hint}</span> : null}
      </div>
      {spark ? <Spark from={spark.from} to={spark.to} className="text-accent" /> : null}
    </article>
  );
}

function Delta({ value, up }: { value: string; up: boolean }) {
  return (
    <span className={cn("rounded-[5px] px-1.5 py-0.5 font-mono text-[11.5px] font-semibold tabular-nums", up ? "bg-success-tint text-success" : "bg-danger-tint text-danger")} dir="ltr">
      {value}
    </span>
  );
}

function Spark({ from, to, className, down = false }: { from: number; to: number; className?: string; down?: boolean }) {
  const start = down ? from : Math.min(from, to);
  const end = down ? to : Math.max(from, to);
  void start;
  void end;
  const points = Array.from({ length: 8 }, (_, index) => {
    const t = index / 7;
    const eased = t * t * (3 - 2 * t);
    return down ? from + (to - from) * eased : from + (to - from) * eased;
  });
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points.map((value, index) => {
    const x = (index / 7) * 96;
    const y = 28 - ((value - min) / span) * 22;
    return [x, y] as const;
  });
  const d = coords.map((point, index) => `${index === 0 ? "M" : "L"}${point[0].toFixed(1)} ${point[1].toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1];
  return (
    <svg viewBox="0 0 96 32" className={cn("pointer-events-none absolute end-3.5 top-3.5 h-7 w-[84px] rtl:-scale-x-100", className)} aria-hidden>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="3" fill="currentColor" />
    </svg>
  );
}

function LoadingRows({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-3 p-5" aria-busy="true">
      <p className="sb-label">{label}</p>
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="h-12 animate-pulse rounded-md bg-surface-sunken" />
      ))}
    </div>
  );
}
