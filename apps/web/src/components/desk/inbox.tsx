"use client";

import { MessagePreview } from "@/components/desk/message-preview";
import { Filter } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { usePoll } from "@/lib/use-poll";
import type { ConversationSummary, Qualification } from "@/lib/types";
import { DEFAULT_SLA_MINUTES, canPerform, type OnboardingView } from "@sabbaq/core";
import { needParts, sourceLabel, TextParts } from "@/lib/display";
import { answeredKpi } from "@/lib/desk-workspace";
import { inboxEmpty, stepHref } from "@/lib/onboarding";
import { copy } from "@/lib/i18n";
import { formatReplyTime, slaOf, slaRank, tickSla } from "@/lib/sla";
import { cn } from "@/lib/utils";
import { previewText } from "@/lib/digits";
import { useProductMode } from "../product-mode";
import { usePrefs } from "../preferences";
import { useDeskQuery } from "./shell";
import { isHardSendFailure } from "../chat/chat-bubble";
import { LangChip, LeadAvatar, ReplyBadge, SlaBadge, SourceChip, StatusBadge } from "./badges";
import { LeadExportBar } from "./lead-export-bar";
import { Seal } from "../logo";
import { btnSecondary, btnSm } from "../ui";

interface Metrics {
  before: { medianMinutes: number | null; unansweredPct: number | null };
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
  const product = useProductMode();
  const t = copy(locale);
  const { q } = useDeskQuery();
  const search = useSearchParams();
  const router = useRouter();
  const { data, error, fetchedAt } = usePoll<ConversationSummary[]>("/api/desk/conversations", 1500);
  const session = usePoll<{ superadmin: boolean; role?: string; workspaceId?: string }>(product ? "/api/desk/session" : null, 30000);
  const office = !product || (session.data != null && canPerform(session.data, "settings"));
  const metrics = usePoll<Metrics>(office ? "/api/desk/metrics" : null, 4000);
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

  const slaMinutes = settings.data?.slaMinutes ?? DEFAULT_SLA_MINUTES;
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

  const fresh = product && data !== null && rows.length === 0;
  const canEdit = Boolean(session.data?.workspaceId) && canPerform(session.data ?? {}, "settings");
  const setup = usePoll<OnboardingView>(fresh && canEdit ? "/api/desk/onboarding" : null, 30000);
  const empty = inboxEmpty({ total: rows.length, shown: filtered.length, view: setup.data });

  const counts = {
    all: ticking.length,
    needs: ticking.filter(({ lead }) => !lead.agent || (lead.status === "handed_off" && !lead.agentAckAt)).length,
    risk: ticking.filter(({ sla }) => sla.state === "at-risk" || sla.state === "breached").length,
    booked: ticking.filter(({ lead }) => lead.status === "viewing_booked" || lead.viewing?.status === "confirmed").length,
  };

  const channelMix = Object.entries(
    ticking.reduce<Record<string, number>>((acc, { lead }) => {
      const key = lead.source || lead.channel;
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {}),
  ).map(([channel, count]) => ({ ...sourceLabel(channel, locale), count }));

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col gap-4 overflow-x-hidden overflow-y-auto p-5 sm:p-6">
      {office ? (
        <div className="order-2 shrink-0 lg:order-0">
          <KpiRow metrics={metrics.data} channelMix={channelMix} locale={locale} t={t} />
        </div>
      ) : null}
      {office ? (
        <div className="order-3 shrink-0 lg:order-0">
          <LeadExportBar />
        </div>
      ) : null}
      <section className="order-1 flex min-h-[320px] shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-surface lg:order-0 lg:min-h-0 lg:flex-1 lg:shrink">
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
              <div className="absolute inset-e-0 z-10 mt-2 w-44 rounded-lg border border-border bg-surface-raised p-3 shadow-md">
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
        {data && empty ? (
          <div className="flex flex-col items-center gap-2.5 px-6 py-10 text-center">
            <Seal />
            <h3 className="text-base font-semibold">{empty.kind === "filtered" ? t.filteredTitle : product ? t.freshTitle : t.emptyTitle}</h3>
            <p className="max-w-sm text-[13.5px] text-text-muted">
              {empty.kind === "filtered" ? t.filteredBody : !product ? t.emptyBody : empty.setup ? t.freshSetupBody : t.freshLiveBody}
            </p>
            {!product && empty.kind === "fresh" ? (
              <Link href="/simulator" className={cn(btnSecondary, "mt-1")}>
                {t.openSimulator}
              </Link>
            ) : product && empty.kind === "fresh" && empty.setup ? (
              <Link href={stepHref(empty.setup)} className={cn(btnSecondary, "mt-1")}>
                {t.freshSetupAction}
              </Link>
            ) : null}
          </div>
        ) : null}
        {filtered.length > 0 ? (
          <div className="min-h-0 flex-1 overflow-auto max-lg:max-h-[70vh]">
            <table className="w-full table-fixed border-collapse text-[13px]">
              <colgroup>
                <col className="w-[21%]" />
                <col className="w-[6%]" />
                <col className="w-[25%]" />
                <col className="w-[12%]" />
                <col className="w-[11%]" />
                <col className="w-[6%]" />
                <col className="w-[19%]" />
              </colgroup>
              <thead>
                <tr>
                  {[t.colLead, t.colSource, t.colNeed, t.colAgent, t.colStatus, t.colSla, t.colLast].map((heading) => (
                    <th key={heading} className="sb-label bg-surface px-1 py-2 text-start font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ lead, sla }, index) => {
                  const preview = lead.lastMessage?.body ? previewText(lead.lastMessage.body) : "";
                  return (
                    <tr
                      key={lead.id}
                      onClick={() => router.push(`/leads/${lead.id}`)}
                      className={cn("h-14 cursor-pointer border-b border-border transition duration-fast", index === 0 ? "bg-accent-tint" : "hover:bg-surface-sunken")}
                    >
                      <td className={cn("h-14 px-1", sla.state === "breached" && "shadow-[inset_3px_0_0_var(--sb-danger)] rtl:shadow-[inset_-3px_0_0_var(--sb-danger)]")}>
                        <div className="flex items-center gap-2.5">
                          <LeadAvatar name={lead.leadName} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {lead.leadName ? (
                                <b className="truncate font-medium leading-[17px]">{lead.leadName}</b>
                              ) : (
                                <b className="truncate font-medium leading-[17px]" dir="ltr">
                                  <bdi>{lead.leadPhone}</bdi>
                                </b>
                              )}
                              {lead.firstReplyMs != null ? <ReplyBadge ms={lead.firstReplyMs} label={t.repliedIn} locale={locale} /> : null}
                            </div>
                            {lead.leadName ? (
                              <small className="block truncate text-[12px] text-text-muted" dir="ltr">
                                <bdi className="sb-phone font-mono">{lead.leadPhone}</bdi>
                              </small>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-1">
                        <SourceChip source={sourceLabel(lead.source || lead.channel, locale).text} latin={sourceLabel(lead.source || lead.channel, locale).latin} />
                      </td>
                      <td className="max-w-0 overflow-hidden px-1 text-[13px] text-text-muted">
                        <NeedLine q={lead.qualification} locale={locale} />
                      </td>
                      <td className="px-1">
                        <AgentName name={lead.agent?.name ?? t.none} />
                      </td>
                      <td className="px-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <StatusBadge status={lead.status} locale={locale} />
                          {lead.optedOut ? (
                            <span className="inline-flex h-[22px] items-center rounded-full bg-surface-sunken px-2 text-[12px] font-medium text-text">
                              {t.optedOut}
                            </span>
                          ) : null}
                          {lead.deliveryWarning ? (
                            <span
                              className="inline-flex h-[22px] items-center rounded-full bg-danger-tint px-2 text-[12px] font-medium text-danger"
                              title={lead.deliveryWarning.reason || undefined}
                            >
                              {isHardSendFailure(lead.deliveryWarning.status, lead.deliveryWarning.reason) ? t.sendFailed : t.notSent}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-0">
                        <SlaBadge state={sla.state} ms={tickSla(sla, now, fetchedAt)} locale={locale} />
                      </td>
                      <td className="max-w-0 overflow-hidden px-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <LangChip language={lead.language} />
                          <MessagePreview text={preview || t.none} className="min-w-0 flex-1 text-[12px] leading-[18px] text-text-muted" />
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

function needsAgent(lead: ConversationSummary): boolean {
  if (lead.status === "lost" || lead.status === "viewing_booked") return false;
  return !lead.agent || (lead.status === "handed_off" && !lead.agentAckAt);
}

function AgentName({ name }: { name: string }) {
  const latin = /[A-Za-z]/.test(name);
  return (
    <bdi dir={latin ? "ltr" : undefined} className="block max-w-full truncate">
      {name}
    </bdi>
  );
}

function NeedLine({ q, locale }: { q: Qualification; locale: "en" | "ar" }) {
  const parts = needParts(q, locale);
  if (!parts.length) return <span className="sb-preview block">—</span>;
  return <TextParts parts={parts} dir={locale === "ar" ? "rtl" : "ltr"} className="sb-preview block text-start text-[12px] leading-[18px]" />;
}

function KpiRow({
  metrics,
  channelMix,
  locale,
  t,
}: {
  metrics: Metrics | null;
  channelMix: Array<{ text: string; latin: boolean; count: number }>;
  locale: "en" | "ar";
  t: ReturnType<typeof copy>;
}) {
  const afterMs = metrics?.after.medianFirstReplyMs ?? null;
  const beforeMinutes = metrics?.before.medianMinutes;
  const beforeMs = typeof beforeMinutes === "number" ? beforeMinutes * 60_000 : null;
  const after = afterMs == null ? null : formatReplyTime(afterMs, locale);
  const before = beforeMs == null ? null : formatReplyTime(beforeMs, locale);
  const deltaMin = afterMs != null && beforeMs != null ? Math.round((beforeMs - afterMs) / 60_000) : null;
  const answeredStat = answeredKpi(
    metrics
      ? {
          leads: metrics.after.leads,
          answeredPct: metrics.after.answeredUnderFiveMinPct,
          beforeUnansweredPct: metrics.before.unansweredPct,
        }
      : null,
  );
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <article className="relative overflow-hidden rounded-lg border border-inverse bg-inverse p-4 text-inverse-fg">
        <div className="sb-label pe-20 leading-4 text-[color-mix(in_oklab,var(--sb-inverse-fg)_65%,transparent)]">{t.median}</div>
        <div className="mt-1 font-mono text-[30px] font-semibold leading-[34px] tracking-tight tabular-nums">
          <bdi dir="ltr">
            {after ? after.value : "—"}
            {after?.unit ? (
              <small className="ms-1 font-sans text-[15px] font-medium tracking-normal text-[color-mix(in_oklab,var(--sb-inverse-fg)_65%,transparent)]">
                {after.unit}
              </small>
            ) : null}
          </bdi>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[color-mix(in_oklab,var(--sb-inverse-fg)_65%,transparent)]">
          {deltaMin != null ? (
            <Delta value={`${deltaMin > 0 ? "−" : "+"}${Math.abs(deltaMin)} ${locale === "ar" ? "دقيقة" : "min"}`} up={deltaMin >= 0} arabic={locale === "ar"} />
          ) : null}
          {before ? (
            <span className="whitespace-nowrap tracking-normal">
              {locale === "ar" ? (
                <>
                  <bdi dir="ltr">{before.value}</bdi>
                  {before.unit ? ` ${before.unit}` : ""} قبل
                </>
              ) : (
                <bdi dir="ltr">{before.text} before</bdi>
              )}
            </span>
          ) : null}
        </div>
        {beforeMs != null && afterMs != null ? <Spark from={beforeMs} to={Math.max(afterMs, 1)} className="text-sb-signal" down /> : null}
      </article>
      <Kpi
        label={t.answered}
        value={answeredStat.value === "—" ? "—" : String(answeredStat.value)}
        unit={answeredStat.unit ? "%" : undefined}
        delta={answeredStat.delta == null ? null : `${answeredStat.delta >= 0 ? "▲" : "▼"} ${Math.abs(answeredStat.delta)} ${t.pts}`}
        up={answeredStat.delta == null || answeredStat.delta >= 0}
        hint={answeredStat.delta == null ? undefined : t.vsBefore}
        spark={
          answeredStat.delta == null || answeredStat.value === "—"
            ? null
            : { from: Math.max(0, answeredStat.value - answeredStat.delta), to: answeredStat.value }
        }
      />
      <Kpi
        label={t.leads}
        value={metrics ? String(metrics.after.leads) : "—"}
        hint={channelMix.length ? undefined : t.vsBefore}
        hintNode={
          channelMix.length ? (
            <span>
              {channelMix.map((item, index) => (
                <span key={item.text}>
                  {index > 0 ? " · " : null}
                  {item.latin ? <bdi dir="ltr">{item.text}</bdi> : item.text} <bdi dir="ltr">{item.count}</bdi>
                </span>
              ))}
            </span>
          ) : null
        }
      />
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
  hintNode,
  spark,
}: {
  label: string;
  value: string;
  unit?: string;
  delta?: string | null;
  up?: boolean;
  hint?: string;
  hintNode?: ReactNode;
  spark?: { from: number; to: number } | null;
}) {
  return (
    <article className="relative overflow-hidden rounded-lg border border-border bg-surface p-4">
      <div className="sb-label">{label}</div>
      <div className="mt-1 text-[30px] font-semibold leading-[34px] tracking-tight tabular-nums">
        <bdi dir="ltr">
          {value}
          {unit ? <small className="ms-1 text-[15px] font-medium text-text-muted">{unit}</small> : null}
        </bdi>
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-[12px] text-text-muted">
        {delta ? <Delta value={delta} up={up} /> : null}
        {hintNode ? <span className="min-w-0">{hintNode}</span> : null}
        {hint && !hintNode ? <span>{hint}</span> : null}
      </div>
      {spark ? <Spark from={spark.from} to={spark.to} className="text-accent" /> : null}
    </article>
  );
}

function Delta({ value, up, arabic = false }: { value: string; up: boolean; arabic?: boolean }) {
  return (
    <span className={cn("sb-chip shrink-0 whitespace-nowrap rounded-[5px] px-1.5 py-0.5 text-[11.5px] font-semibold tabular-nums tracking-normal", arabic ? "font-sans" : "font-mono", up ? "bg-success-tint text-success" : "bg-danger-tint text-danger")} dir="ltr">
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
    <svg viewBox="0 0 96 32" className={cn("pointer-events-none absolute inset-e-3 top-10 h-5 w-16 rtl:-scale-x-100", className)} aria-hidden>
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
