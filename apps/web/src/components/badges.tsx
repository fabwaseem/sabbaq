"use client";

import { AlertTriangle, Check, Clock, Pause, User } from "lucide-react";
import type { Locale } from "@/components/preferences";
import { leadInitials } from "@/lib/assistant";
import { statusText } from "@/lib/i18n";
import { formatClock, formatReply, type DurationLocale, type SlaState } from "@/lib/sla";
import { cn } from "@/lib/utils";

const STATUS_CLASS: Record<string, string> = {
  new: "bg-inverse text-inverse-fg",
  qualifying: "bg-surface-sunken text-text",
  qualified: "bg-accent-tint text-accent-text",
  handed_off: "bg-surface-sunken text-text shadow-[inset_0_0_0_1px_var(--sb-border-strong)]",
  viewing_booked: "bg-success-tint text-success",
  lost: "bg-transparent text-text-subtle shadow-[inset_0_0_0_1px_var(--sb-border)]",
};

export function StatusBadge({ status, locale }: { status: string; locale: Locale }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center rounded-full px-2 text-[12px] font-medium whitespace-nowrap",
        STATUS_CLASS[status] ?? "bg-surface-sunken text-text",
      )}
    >
      {statusText(status, locale)}
    </span>
  );
}

const SLA_CLASS: Record<SlaState, string> = {
  "on-track": "bg-sla-on-track-bg text-sla-on-track",
  "at-risk": "bg-sla-at-risk-bg text-sla-at-risk",
  breached: "bg-sla-breached-bg text-sla-breached",
  met: "bg-sla-met-bg text-sla-met",
  paused: "bg-sla-paused-bg text-sla-paused",
  live: "bg-accent text-accent-fg",
};

export function SlaBadge({ state, ms, large = false, locale = "en" }: { state: SlaState; ms: number | null; large?: boolean; locale?: DurationLocale }) {
  const breached = state === "breached";
  const label = state === "paused" && ms == null ? "—" : formatClock(ms, breached, locale);
  return (
    <span
      className={cn(
        "sb-timer inline-flex items-center gap-1 rounded-md font-mono font-semibold tabular-nums",
        large ? "h-8 px-2.5 text-sm" : "h-6 px-1 text-[12px]",
        SLA_CLASS[state],
      )}
      dir="ltr"
    >
      <SlaIcon state={state} />
      <span>{label}</span>
    </span>
  );
}

function SlaIcon({ state }: { state: SlaState }) {
  const className = "sb-no-flip h-3.5 w-3.5";
  if (state === "live") return <span className="h-1.5 w-1.5 rounded-full bg-current animate-sla-pulse shadow-[0_0_0_3px_color-mix(in_oklab,currentColor_25%,transparent)]" />;
  if (state === "breached") return <AlertTriangle className={className} strokeWidth={2} aria-hidden />;
  if (state === "met") return <Check className={className} strokeWidth={2.25} aria-hidden />;
  if (state === "paused") return <Pause className={className} strokeWidth={2} aria-hidden />;
  return <Clock className={className} strokeWidth={2} aria-hidden />;
}

export function ReplyBadge({ ms, large = false, label, locale = "en" }: { ms: number; large?: boolean; label: string; locale?: DurationLocale }) {
  const slow = ms >= 5 * 60_000;
  const time = formatReply(ms, locale);
  return (
    <span className={cn("sb-reply", large && "sb-reply--lg", slow && "sb-reply--slow")} dir="ltr" title={`${label} ${time}`}>
      {large ? <small>{label}</small> : null}
      <b>{time}</b>
    </span>
  );
}

export function LeadAvatar({ name, size = "md" }: { name: string | null; size?: "sm" | "md" }) {
  const initials = leadInitials(name);
  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-surface-sunken font-semibold text-text",
        size === "sm" ? "h-8 w-8 text-[11px]" : "h-[30px] w-[30px] text-[11px]",
      )}
    >
      {initials ?? <User className="h-3.5 w-3.5 text-text-muted" strokeWidth={1.75} />}
    </div>
  );
}

export function SourceChip({ source, latin = true }: { source: string; latin?: boolean }) {
  return (
    <span
      lang={latin ? "en" : undefined}
      dir={latin ? "ltr" : undefined}
      className="sb-chip inline-flex max-w-full rounded-sm border border-border px-1 py-px font-mono text-[10.5px] tracking-[0.04em] text-text-muted"
    >
      {latin ? <bdi>{source}</bdi> : source}
    </span>
  );
}

export function LangChip({ language }: { language: string }) {
  return (
    <span lang="en" className="inline-flex rounded-sm bg-surface-sunken px-1 py-0.5 font-mono text-[10px] font-semibold text-text-muted">
      {language === "ar" ? "AR" : "EN"}
    </span>
  );
}
