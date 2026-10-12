"use client";

import { DEFAULT_SLA_MINUTES } from "@sabbaq/core";
import { paragraphDirection } from "@sabbaq/core/bidi";
import { ArrowLeft, Phone, Send } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { conversationMiddle } from "@/lib/desk-workspace";
import { deskSend, usePoll } from "@/lib/use-poll";
import type { ChatMessage, ConversationSummary, Interactive, Listing, Qualification, Settings } from "@/lib/types";
import { agentLabel, assistantLabel } from "@/lib/assistant";
import { previewText, westernDigits } from "@/lib/digits";
import { MessagePreview } from "@/components/desk/message-preview";
import { listingMetaParts, listingPriceParts, listingTitleParts, summaryParts, TextParts } from "@/lib/display";
import { copy, handedLine, replyAs } from "@/lib/i18n";
import { formatClock, slaOf, tickSla } from "@/lib/sla";
import { cn } from "@/lib/utils";
import { usePrefs } from "../preferences";
import { useProductMode } from "../product-mode";
import { LangChip, LeadAvatar, ReplyBadge, SlaBadge, StatusBadge } from "./badges";
import { ChatBubble, QuickReplies, TypingDots, type BubbleRole, type Tick } from "../chat/chat-bubble";
import { QualifyGrid } from "./qualify";
import { Seal } from "../logo";
import { btnGhost, btnPrimary, btnSecondary, inputClass } from "../ui";

interface Detail {
  id: string;
  leadPhone: string;
  leadName: string | null;
  channel?: string;
  serviceWindowOpen?: boolean;
  status: string;
  language: string;
  summary: string;
  messages: ChatMessage[];
  state: {
    qualification: Qualification;
    viewing: { labelEn: string; labelAr: string; status: string } | null;
    routeReason: string | null;
    handoffReason: string | null;
    escalationReason?: string | null;
    agentName: string | null;
    offeredListingRefs?: string[];
    optedOut?: boolean;
    humanHeld?: boolean;
  };
  assignedAgent: { id?: string; name: string; phone: string } | null;
  cost: { usd: number; aed: number; whatsappMessages: number; inputTokens: number; outputTokens: number };
  firstInboundAt: string | null;
  sourceReceivedAt?: string | null;
  firstReplyAt: string | null;
  handedOffAt: string | null;
  agentAckAt: string | null;
  slaAlertedAt: string | null;
}

export function ConversationDesk({
  id,
  cardDirection = (card) => (card ? paragraphDirection(card.body) : "ltr"),
}: {
  id?: string;
  cardDirection?: (card: { body: string } | null | undefined) => "rtl" | "ltr";
}) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const arabic = locale === "ar";
  const router = useRouter();
  const { data: leads, fetchedAt } = usePoll<ConversationSummary[]>("/api/desk/conversations", 1500);
  const product = useProductMode();
  const { data: settings } = usePoll<Settings>("/api/desk/settings", 5000);
  const { data: listings } = usePoll<Listing[]>("/api/desk/listings", 10000);
  const selected = id ?? leads?.[0]?.id ?? null;
  const middle = conversationMiddle(leads ? leads.length : null, id);
  const { data, error } = usePoll<Detail>(selected ? `/api/desk/conversations/${selected}` : null, 1200);
  const [now, setNow] = useState(() => Date.now());
  const [reply, setReply] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const leadMessages = useMemo(() => (data?.messages ?? []).filter((message) => message.audience === "lead"), [data]);
  const managerAlerts = useMemo(
    () =>
      (data?.messages ?? []).filter(
        (message) =>
          message.audience === "manager" &&
          (message.meta?.reason === "send_failed" || message.meta?.reason === "llm_fallback"),
      ),
    [data],
  );

  useEffect(() => {
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [leadMessages.length, busy, selected]);

  const brokerage = settings?.brokerageName?.trim() || "Brokerage";
  const assistant = assistantLabel(brokerage, arabic || data?.language === "ar");
  const agentName = data?.assignedAgent?.name || data?.state.agentName || t.unassigned;
  const contactAt = data?.sourceReceivedAt ?? data?.firstInboundAt;
  const replyMs = contactAt && data?.firstReplyAt ? new Date(data.firstReplyAt).getTime() - new Date(contactAt).getTime() : null;

  const sla = data
    ? slaOf({
        status: data.status,
        agent: data.assignedAgent,
        firstReplyMs: replyMs,
        waitingMs: contactAt && !data.firstReplyAt ? now - new Date(contactAt).getTime() : null,
        slaRemainingMs:
          data.handedOffAt && !data.agentAckAt && !data.slaAlertedAt
            ? new Date(data.handedOffAt).getTime() + (settings?.slaMinutes ?? DEFAULT_SLA_MINUTES) * 60_000 - now
            : null,
        slaAlertedAt: data.slaAlertedAt,
        agentAckAt: data.agentAckAt,
        shadowMode: settings?.shadowMode,
        slaMinutes: settings?.slaMinutes ?? DEFAULT_SLA_MINUTES,
      })
    : null;

  const agentCard = (data?.messages ?? []).filter((message) => message.audience === "agent" && message.direction === "out").at(-1) ?? null;
  const last = leadMessages.at(-1);
  const waitingForBot = Boolean(last && last.direction === "in" && now - new Date(last.createdAt).getTime() < 20000 && last.status !== "draft");

  async function sendReply() {
    if (!data || !reply.trim() || data.state.optedOut || (data.channel === "whatsapp" && data.serviceWindowOpen === false)) return;
    setBusy(true);
    try {
      await deskSend(`/api/desk/conversations/${data.id}/reply`, "POST", { body: reply });
      setReply("");
      setToast(t.sentToast);
    } catch (error) {
      setToast(error instanceof Error && error.message ? error.message : t.failed);
    } finally {
      setBusy(false);
    }
  }

  async function act(action: "ack" | "confirm" | "decline") {
    if (!data) return;
    try {
      await deskSend(`/api/desk/conversations/${data.id}/agent`, "POST", { action });
      setToast(action === "confirm" ? t.viewingConfirmed : t.acknowledge);
    } catch {
      setToast(t.failed);
    }
  }

  const optedOut = data?.state.optedOut === true;
  const humanHeld = data?.state.humanHeld === true;
  const windowClosed = data?.channel === "whatsapp" && data.serviceWindowOpen === false;
  const offeredRef = data?.state.offeredListingRefs?.[0];
  const offered = offeredRef ? listings?.find((listing) => listing.ref === offeredRef) : undefined;
  const hasSlot = Boolean(data?.state.viewing && data.state.viewing.status !== "declined");
  const quick = latestQuick(leadMessages);

  return (
    <div className="grid h-full grid-cols-1 overflow-hidden lg:grid-cols-[252px_minmax(0,1fr)] xl:grid-cols-[252px_minmax(0,1fr)_260px]">
      <aside className={cn("overflow-auto border-e border-border bg-surface", id ? "hidden lg:block" : "block")}>
        {(leads ?? []).map((lead) => {
          const preview = lead.lastMessage?.body ? previewText(lead.lastMessage.body) : "";
          const rowSla = slaOf({ ...lead, slaMinutes: settings?.slaMinutes ?? DEFAULT_SLA_MINUTES, shadowMode: settings?.shadowMode });
          return (
            <button
              key={lead.id}
              type="button"
              onClick={() => router.push(`/leads/${lead.id}`)}
              className={cn(
                "flex w-full gap-2 border-b border-border px-3 py-2.5 text-start transition duration-fast",
                lead.id === selected ? "bg-accent-tint" : "hover:bg-surface-sunken",
              )}
            >
              <LeadAvatar name={lead.leadName} size="sm" />
              <div className="min-w-0 flex-1">
                {lead.leadName ? (
                  <div className="flex items-center gap-1.5">
                    <b className="min-w-0 flex-1 truncate text-[13px] font-medium">{lead.leadName}</b>
                    <SlaBadge state={rowSla.state} ms={tickSla(rowSla, now, fetchedAt)} locale={locale} />
                  </div>
                ) : (
                  <b className="block whitespace-nowrap font-mono text-[12px] font-medium leading-4 tracking-tight" dir="ltr">
                    <bdi>{lead.leadPhone}</bdi>
                  </b>
                )}
                <div className="mt-0.5 flex min-w-0 items-center gap-1">
                  {lead.leadName ? null : <SlaBadge state={rowSla.state} ms={tickSla(rowSla, now, fetchedAt)} locale={locale} />}
                  <LangChip language={lead.language} />
                  <MessagePreview text={preview || t.none} className="min-w-0 flex-1 text-[12px] text-text-muted" />
                </div>
              </div>
            </button>
          );
        })}
        {leads && leads.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <Seal />
            <p className="text-sm font-medium">{product ? t.freshTitle : t.emptyTitle}</p>
            <p className="text-sm text-text-muted">{product ? t.freshLiveBody : t.emptyBody}</p>
          </div>
        ) : null}
      </aside>
      <section className={cn("min-w-0 flex-col overflow-hidden bg-bg", id ? "flex" : "hidden lg:flex")}>
        {middle === "empty" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
            <Seal />
            <p className="text-sm font-medium">{product ? t.freshTitle : t.emptyTitle}</p>
            <p className="max-w-sm text-sm text-text-muted">{product ? t.freshLiveBody : t.emptyBody}</p>
          </div>
        ) : null}
        {middle === "open" && !data && !error ? (
          <div className="p-6" aria-busy="true">
            <div className="h-8 w-48 animate-pulse rounded bg-surface-sunken" />
            <p className="sb-label mt-4">{t.loading}</p>
          </div>
        ) : null}
        {error ? <p className="p-6 text-sm text-danger">{t.failed}</p> : null}
        {data ? (
          <>
            <header className="sb-conv-header flex h-[60px] min-w-0 shrink-0 items-center gap-2 overflow-hidden border-b border-border bg-surface px-3">
              {id ? (
                <Link href="/" className={cn(btnGhost, "h-8 w-8 shrink-0 px-0 lg:hidden")} aria-label={t.back}>
                  <ArrowLeft className="h-4 w-4 rtl:-scale-x-100" strokeWidth={1.75} />
                </Link>
              ) : null}
              <LeadAvatar name={data.leadName} />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <h2 className="min-w-0 truncate text-[15px] font-semibold leading-5" dir={data.leadName ? undefined : "ltr"}>
                    {data.leadName ? data.leadName : <bdi>{data.leadPhone}</bdi>}
                  </h2>
                  <span className="shrink-0">
                    <StatusBadge status={data.status} locale={locale} />
                  </span>
                  {optedOut ? (
                    <span className="inline-flex h-[22px] shrink-0 items-center rounded-full bg-surface-sunken px-2 text-[12px] font-medium text-text">
                      {t.optedOut}
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
                  {data.leadName ? (
                    <bdi dir="ltr" className="sb-phone shrink-0 font-mono text-[12px] text-text-muted">
                      {data.leadPhone}
                    </bdi>
                  ) : null}
                  <span className="truncate text-[12px] leading-4 text-text-muted">
                    {data.language === "ar" ? t.arabic : t.english}
                    {" · "}
                    {data.assignedAgent?.name ?? t.unassigned}
                  </span>
                </div>
              </div>
              <div className="flex min-w-0 shrink items-center gap-1.5">
                {replyMs != null ? (
                  <span className="hidden md:inline-flex">
                    <ReplyBadge ms={replyMs} label={t.repliedIn} locale={locale} />
                  </span>
                ) : null}
                <a href={`tel:${data.leadPhone}`} className={cn(btnSecondary, "h-8 shrink-0 whitespace-nowrap px-2.5 text-[13px]")} aria-label={t.call}>
                  <Phone className="h-4 w-4" strokeWidth={1.75} />
                  <span className="max-md:sr-only">{t.call}</span>
                </a>
                <button
                  type="button"
                  aria-label={humanHeld ? t.handBack : t.takeOver}
                  className={cn(btnPrimary, "h-8 min-w-0 shrink px-2.5 text-[13px]")}
                  onClick={() => {
                    if (!data) return;
                    void deskSend(`/api/desk/conversations/${data.id}/handoff`, "POST", { action: humanHeld ? "return" : "take" })
                      .then(() => setToast(humanHeld ? t.handBack : t.takeOver))
                      .catch((error: unknown) => setToast(error instanceof Error && error.message ? error.message : t.failed));
                  }}
                >
                  <span className="block max-w-22 truncate md:max-w-none">{humanHeld ? t.handBack : t.takeOver}</span>
                </button>
              </div>
            </header>
            {managerAlerts.length > 0 ? (
              <div className="border-b border-danger/30 bg-danger-tint px-4 py-2 text-[13px] text-danger">
                <b className="font-medium">{t.managerAlert}</b>
                {managerAlerts.map((message) => (
                  <p key={message.id} className="mt-1 whitespace-pre-wrap">
                    {message.body}
                  </p>
                ))}
              </div>
            ) : null}
            <div ref={scroller} className="sb-thread sb-thread--desk min-h-0 flex-1 overflow-auto">
              {threadItems(data, leadMessages, assistant, agentName, arabic, formatClock((settings?.slaMinutes ?? DEFAULT_SLA_MINUTES) * 60_000, false, locale)).map((item) =>
                item.kind === "system" ? (
                  <div key={item.key} className="sb-system">
                    {item.text}
                  </div>
                ) : (
                  <div key={item.message.id} className="contents">
                    <ChatBubble
                      message={item.message}
                      role={item.role}
                      label={item.label}
                      tick={item.tick}
                      draft={item.draft}
                      notSent={t.notSent}
                      sendFailed={t.sendFailed}
                      originalDraft={t.originalDraft}
                      earlier={t.earlier}
                      outside={t.outsideWindow}
                      voiceLabel={t.voiceNote}
                      sourcesLabel={t.sources}
                      groundingBlocked={t.groundingBlocked}
                    />
                    {item.draft ? (
                      <div className="flex w-(--sb-chat-max-width) flex-col gap-2 self-end">
                        <textarea
                          className="min-h-[72px] w-full rounded-md border border-border-strong bg-surface p-2 text-sm disabled:opacity-60"
                          value={drafts[item.message.id] ?? item.message.body}
                          disabled={optedOut || windowClosed}
                          onChange={(event) => setDrafts((prev) => ({ ...prev, [item.message.id]: event.target.value }))}
                        />
                        <button
                          type="button"
                          className={cn(btnPrimary, "self-end")}
                          disabled={optedOut || windowClosed}
                          onClick={() =>
                            void deskSend(`/api/desk/conversations/${data.id}/approve`, "POST", {
                              messageId: item.message.id,
                              body: drafts[item.message.id] ?? item.message.body,
                            })
                              .then(() => setToast(t.approvedToast))
                              .catch((error: unknown) => setToast(error instanceof Error && error.message ? error.message : t.failed))
                          }
                        >
                          {t.approve}
                        </button>
                      </div>
                    ) : null}
                  </div>
                ),
              )}
              {quick ? <QuickReplies labels={quick} /> : null}
              {waitingForBot ? <TypingDots label={assistant} /> : null}
            </div>
            {windowClosed ? (
              <p className="border-t border-border bg-surface-sunken px-4 py-2 text-[13px] text-text">{t.windowClosed}</p>
            ) : null}
            <form
              className="flex shrink-0 items-center gap-2 border-t border-border bg-surface px-4 py-2.5"
              onSubmit={(event) => {
                event.preventDefault();
                void sendReply();
              }}
            >
              <textarea
                ref={composer}
                rows={1}
                value={reply}
                onChange={(event) => setReply(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendReply();
                  }
                }}
                placeholder={optedOut ? t.optedOutHint : windowClosed ? t.windowClosed : replyAs(agentName, locale)}
                disabled={optedOut || windowClosed}
                className={cn(inputClass, "box-border h-10! min-h-0 flex-1 resize-none py-[9px]! leading-5! disabled:opacity-60")}
              />
              <button type="submit" className={cn(btnPrimary, "h-10 shrink-0 whitespace-nowrap px-3")} disabled={busy || optedOut || windowClosed || !reply.trim()}>
                <Send className="sb-flip h-4 w-4" strokeWidth={1.75} />
                {t.send}
              </button>
            </form>
          </>
        ) : null}
      </section>
      <aside className="hidden flex-col gap-4 overflow-auto border-s border-border bg-surface p-[18px] xl:flex">
        {sla ? (
          <div className={cn("flex items-center gap-3.5 rounded-lg p-3.5", panelTint(sla.state))}>
            <div>
              <div className="sb-label">{t.agentSla}</div>
              <div className="mt-1 font-mono text-[26px] font-semibold leading-none tabular-nums" dir="ltr">
                {sla.state === "paused" && sla.ms == null ? "—" : formatClock(sla.ms, sla.state === "breached", locale)}
              </div>
            </div>
          </div>
        ) : null}
        {data ? (
          <>
            <div>
              <h3 className="sb-label mb-2">{t.qualification}</h3>
              <QualifyGrid q={data.state.qualification} language={data.language} />
            </div>
            {offered ? (
              <div className="rounded-lg border border-border p-3">
                <div className="sb-label">{t.listing}</div>
                <p className="mt-1 text-sm font-medium">
                  <TextParts parts={listingTitleParts(offered.bedrooms, offered.building, locale)} />
                </p>
                <p className="font-mono text-[12px] text-text-muted">
                  <TextParts parts={listingMetaParts(offered.ref, offered.sizeSqft, offered.priceAed, locale)} />
                </p>
                {locale === "ar" ? (
                  <p className="whitespace-nowrap font-mono text-[12px] text-text-muted">
                    <TextParts parts={listingPriceParts(offered.priceAed)} />
                  </p>
                ) : null}
              </div>
            ) : null}
            <div
              className={cn(
                "rounded-lg p-3",
                data.state.viewing?.status === "confirmed"
                  ? "bg-(--sb-c-graphite) text-(--sb-c-chalk)"
                  : "border border-border bg-surface text-text",
              )}
            >
              <div className="text-[12px] font-medium">{data.state.viewing?.status === "confirmed" ? t.viewingConfirmed : t.viewing}</div>
              <p className="mt-1 text-sm" dir={arabic ? "rtl" : "ltr"}>
                {data.state.viewing
                  ? westernDigits(arabic ? data.state.viewing.labelAr : data.state.viewing.labelEn)
                  : t.notRequested}
              </p>
            </div>
            {data.state.escalationReason ? (
              <p className="text-[13px] leading-5 text-danger">Escalation: {data.state.escalationReason}</p>
            ) : null}
            <p className="text-[13px] leading-5 text-text-muted">
              {locale === "ar" ? (
                <TextParts parts={summaryParts(data.state.qualification, data.state.handoffReason)} />
              ) : (
                data.summary
              )}
            </p>
            {agentCard ? (
              <div>
                <div className="sb-label mb-1">{t.agentCard}</div>
                <pre
                  dir={cardDirection(agentCard)}
                  className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-surface-sunken p-2.5 font-sans text-[12px] leading-relaxed text-text"
                >
                  {westernDigits(agentCard.body)}
                </pre>
              </div>
            ) : null}
            <div className="mt-auto flex flex-col gap-2">
              <button type="button" className={btnSecondary} onClick={() => void act("ack")}>
                {t.acknowledge}
              </button>
              {hasSlot ? (
                <>
                  <button type="button" className={btnPrimary} onClick={() => void act("confirm")}>
                    {t.confirmViewing}
                  </button>
                  <button type="button" className={btnSecondary} onClick={() => void act("decline")}>
                    {t.decline}
                  </button>
                </>
              ) : null}
              <p className="font-mono text-[11px] text-text-muted tabular-nums">
                {t.costLine} AED {data.cost.aed.toFixed(2)} · {data.cost.whatsappMessages} · {data.cost.inputTokens + data.cost.outputTokens}
              </p>
            </div>
          </>
        ) : null}
      </aside>
      {toast ? (
        <div className="fixed bottom-4 inset-e-4 z-30 w-[360px] max-w-[calc(100vw-2rem)] rounded-lg bg-inverse p-3 text-inverse-fg shadow-lg" role="status">
          <div className="text-sm font-semibold">{toast}</div>
          <button type="button" className="mt-1 text-[12px] opacity-70" onClick={() => setToast(null)}>
            OK
          </button>
        </div>
      ) : null}
    </div>
  );
}

function panelTint(state: string): string {
  if (state === "breached") return "bg-sla-breached-bg text-sla-breached";
  if (state === "at-risk") return "bg-sla-at-risk-bg text-sla-at-risk";
  if (state === "on-track" || state === "live") return "bg-sla-on-track-bg text-sla-on-track";
  if (state === "met") return "bg-sla-met-bg text-sla-met";
  return "bg-surface-sunken text-text-muted";
}

interface BubbleItem {
  kind: "bubble";
  key: string;
  message: ChatMessage;
  role: BubbleRole;
  label?: string;
  tick: Tick;
  draft: boolean;
}

interface SystemItem {
  kind: "system";
  key: string;
  text: string;
  at: number;
}

function threadItems(data: Detail, messages: ChatMessage[], assistant: string, agentName: string, arabic: boolean, slaLabel: string): Array<BubbleItem | SystemItem> {
  const agentOuts = (data.messages ?? []).filter((message) => message.audience === "agent" && message.direction === "out");
  const items: Array<BubbleItem | SystemItem> = messages.map((message) => {
    const fromAgent =
      Boolean(message.meta?.echo) ||
      (message.direction === "out" &&
        agentOuts.some((agent) => agent.body === message.body && Math.abs(+new Date(agent.createdAt) - +new Date(message.createdAt)) < 8000));
    const role: BubbleRole = message.direction === "in" ? "in" : fromAgent ? "agent" : "ai";
    const laterInbound = messages.some(
      (other) => other.direction === "in" && new Date(other.createdAt) > new Date(message.createdAt),
    );
    const draft = message.status === "draft";
    let tick: Tick = "none";
    if (
      message.direction === "out" &&
      !draft &&
      message.status !== "failed" &&
      message.status !== "not_sent" &&
      message.status !== "window_closed" &&
      message.status !== "sending" &&
      message.status !== "internal" &&
      !message.meta?.internal
    ) {
      tick = laterInbound ? "read" : "sent";
    }
    return {
      kind: "bubble" as const,
      key: message.id,
      message,
      role,
      label: role === "ai" ? assistant : role === "agent" ? agentLabel(fromAgent ? agentName : agentName, arabic) : undefined,
      tick,
      draft,
    };
  });
  if (data.handedOffAt) {
    const at = new Date(data.handedOffAt).getTime();
    items.push({
      kind: "system",
      key: "handoff",
      text: handedLine(agentName, slaLabel, arabic ? "ar" : "en"),
      at,
    });
  }
  return items.sort((a, b) => {
    const aAt = a.kind === "system" ? a.at : +new Date(a.message.createdAt);
    const bAt = b.kind === "system" ? b.at : +new Date(b.message.createdAt);
    return aAt - bAt;
  });
}

function latestQuick(messages: ChatMessage[]): string[] | null {
  const latest = [...messages].reverse().find((message) => message.direction === "out" && message.interactive && message.status !== "draft");
  if (!latest?.interactive) return null;
  const answered = messages.some((message) => message.direction === "in" && new Date(message.createdAt) > new Date(latest.createdAt));
  if (answered) return null;
  return labelsOf(latest.interactive);
}

function labelsOf(interactive: Interactive): string[] {
  if (interactive.kind === "buttons") return interactive.buttons.map((button) => button.title);
  return interactive.sections.flatMap((section) => section.rows.map((row) => row.title));
}
