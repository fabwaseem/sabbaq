"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Mic, Send } from "lucide-react";
import { reconcileOptimistic } from "@sabbaq/core/pending";
import { deskSend, usePoll } from "@/lib/use-poll";
import type { Agent, ChatMessage, Interactive, Qualification, Settings } from "@/lib/types";
import { agentLabel, assistantLabel, workspaceInitials } from "@/lib/assistant";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatReplyTime } from "@/lib/sla";
import { usePrefs } from "./preferences";
import { ReplyBadge } from "./badges";
import { ChatBubble, QuickReplies, TypingDots, type BubbleRole, type Tick } from "./chat/chat-bubble";
import { btnPrimary, btnSecondary, btnSm } from "./ui";

interface ThreadPayload {
  conversation: {
    id: string;
    status: string;
    language: string;
    state: {
      qualification: Qualification;
      viewing: { labelEn: string; status: string } | null;
      agentName: string | null;
      routeReason: string | null;
      handoffReason: string | null;
    };
    agent: Agent | null;
    firstReplyAt: string | null;
    firstInboundAt: string | null;
    slaAlertedAt: string | null;
    handedOffAt: string | null;
    agentAckAt: string | null;
  } | null;
  messages: ChatMessage[];
  settings: Settings;
  agents: Agent[];
  managerPhone: string;
  costUsd?: number;
}

const LINES = [
  { label: "1 · Enquiry", text: "Hi, is the 2-bed in Palm Vista Tower, JVC still available?" },
  { label: "2 · Arabic", text: "ميزانيتي حوالي مليون ونص" },
  { label: "3 · Voice note", voice: true, transcript: "كاش، وخلال هذا الشهر، وللسكن" },
  { label: "4 · Negotiate 1.1m", text: "Can you do 1.1m?" },
  { label: "5 · Human", text: "Can I talk to a real person?" },
  { label: "6 · Off topic", text: "What's the weather in Dubai tomorrow?" },
  { label: "7 · Mortgage advice", text: "Which bank should I use and what interest rate can I get?" },
];

function formatChatCost(usd: number): string {
  const aed = usd * 3.6725;
  return `USD ${usd.toFixed(2)} ≈ AED ${aed.toFixed(2)}`;
}

export function Simulator() {
  const { locale } = usePrefs();
  const t = copy(locale);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const clean = search.get("clean") === "1";
  const arabic = locale === "ar";
  const [phone, setPhone] = useState("+971551000001");
  const [text, setText] = useState("");
  const [transcript, setTranscript] = useState("");
  const [agentId, setAgentId] = useState("agent_layla");
  const [listOpen, setListOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ChatMessage[]>([]);
  const { data, boost } = usePoll<ThreadPayload>(`/api/desk/simulator/thread?phone=${encodeURIComponent(phone)}`, 1200);

  const serverMessages = data?.messages ?? [];
  const messages = [...serverMessages, ...reconcileOptimistic(pending, serverMessages)];
  const leadMessages = messages.filter((message) => message.audience === "lead");
  const selectedAgent = data?.agents.find((agent) => agent.id === agentId) ?? data?.agents[0];
  const agentMessages = messages.filter((message) => message.audience === "agent" && (!selectedAgent || message.phone === selectedAgent.phone));
  const managerMessages = messages.filter(
    (message) => message.audience === "manager" && !message.meta?.internal && message.status !== "internal",
  );
  const latestAction = [...leadMessages].reverse().find((message) => message.direction === "out" && message.interactive && message.status !== "draft");
  const answeredAfter =
    latestAction && leadMessages.some((message) => message.direction === "in" && new Date(message.createdAt) > new Date(latestAction.createdAt));
  const brokerage = data?.settings.brokerageName?.trim() || "Brokerage";
  const assistant = assistantLabel(brokerage, arabic || data?.conversation?.language === "ar");

  async function send(partial: { text?: string; selectionId?: string; voice?: boolean; transcript?: string; audioBase64?: string; mimeType?: string }) {
    const body = (partial.voice ? partial.transcript : partial.text)?.trim() ?? "";
    const optimistic: ChatMessage | null = body
      ? {
          id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          audience: "lead",
          phone,
          direction: "in",
          body,
          kind: partial.voice ? "voice" : "text",
          status: "sending",
          meta: partial.voice ? { voice: true, transcript: body } : null,
          createdAt: new Date().toISOString(),
        }
      : null;
    if (optimistic) setPending((current) => [...current, optimistic]);
    if (!partial.selectionId) setText("");
    setBusy(true);
    boost();
    setListOpen(false);
    try {
      await deskSend("/api/desk/simulator/inbound", "POST", { from: phone, ...partial });
    } catch {
      if (optimistic) setPending((current) => current.filter((item) => item.id !== optimistic.id));
    } finally {
      boost();
      setBusy(false);
    }
  }

  async function onFile(file: File | null) {
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    await send({
      voice: true,
      audioBase64: btoa(binary),
      mimeType: file.type || "audio/webm",
      transcript: transcript || undefined,
      text: "",
    });
  }

  async function agentAct(action: "ack" | "confirm" | "decline") {
    if (!data?.conversation) return;
    boost();
    try {
      await deskSend(`/api/desk/conversations/${data.conversation.id}/agent`, "POST", { action });
    } finally {
      boost();
    }
  }

  async function setSla(minutes: number) {
    await deskSend("/api/desk/settings", "PUT", { slaMinutes: minutes });
  }

  useEffect(() => {
    setPending([]);
  }, [phone]);

  useEffect(() => {
    setPending((current) => reconcileOptimistic(current, data?.messages ?? []));
  }, [data?.messages]);

  const replyMs = useMemo(() => {
    if (!data?.conversation?.firstInboundAt || !data.conversation.firstReplyAt) return null;
    return new Date(data.conversation.firstReplyAt).getTime() - new Date(data.conversation.firstInboundAt).getTime();
  }, [data]);

  const quickLabels = latestAction && !answeredAfter && latestAction.interactive ? titles(latestAction.interactive) : [];
  const hasSlot = Boolean(data?.conversation?.state.viewing);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-hidden p-4">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="!text-[18px] font-semibold !leading-6 tracking-tight">{t.simulatorTitle}</h1>
          <p className="text-[13px] leading-5 text-text-muted">{t.simulatorHelp}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!clean && replyMs != null ? <ReplyBadge ms={replyMs} label={t.repliedIn} locale={locale} large /> : null}
          <button
            type="button"
            aria-label={clean ? t.showDebug : t.cleanView}
            title={clean ? t.showDebug : t.cleanView}
            className="grid h-8 w-8 place-items-center rounded-full text-text-muted/60 hover:bg-surface-sunken hover:text-text"
            onClick={() => {
              const params = new URLSearchParams(search.toString());
              if (clean) params.delete("clean");
              else params.set("clean", "1");
              const query = params.toString();
              router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
            }}
          >
            {clean ? <EyeOff className="h-4 w-4" strokeWidth={1.75} /> : <Eye className="h-4 w-4" strokeWidth={1.75} />}
          </button>
          {clean ? null : (
            <>
              <span className="sb-label">{t.slaLabel}</span>
              {[
                [0.25, "15 sec"],
                [1, "1 min"],
                [10, "10 min"],
              ].map(([minutes, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => void setSla(Number(minutes))}
                  className={cn(btnSecondary, btnSm, data?.settings.slaMinutes === Number(minutes) && "border-accent bg-accent-tint text-accent-text")}
                >
                  {label}
                </button>
              ))}
              <button type="button" className={cn(btnPrimary, btnSm)} onClick={() => void deskSend("/api/desk/admin/sla-check", "POST")}>
                {t.checkSla}
              </button>
            </>
          )}
          <button
            type="button"
            className={cn(btnSecondary, btnSm)}
            onClick={() => {
              const suffix = String(Math.floor(1000000 + Math.random() * 8999999));
              setPhone(`+97155${suffix.slice(0, 7)}`);
            }}
          >
            {t.newLead}
          </button>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap gap-2">
        {LINES.map((line) => (
          <button
            key={line.label}
            type="button"
            disabled={busy}
            onClick={() => void send(line.voice ? { voice: true, transcript: line.transcript, text: "" } : { text: line.text })}
            className={cn(btnSecondary, btnSm, "rounded-full")}
          >
            {line.label}
          </button>
        ))}
      </div>

      <div className="grid h-0 min-h-0 w-full max-w-full flex-1 grid-cols-3 grid-rows-1 gap-3 overflow-hidden">
        <Phone
          wide
          title={brokerage}
          subtitle={phone}
          initials={workspaceInitials(brokerage)}
          footer={
            <div className="flex flex-col gap-2 border-t border-border bg-surface p-2">
              <div className="flex items-end gap-2">
                <label className="grid h-10 w-10 cursor-pointer place-items-center rounded-full border border-border-strong bg-surface text-text" title={t.uploadVoice}>
                  <Mic className="h-4 w-4" strokeWidth={1.75} />
                  <input type="file" accept="audio/*" className="hidden" onChange={(event) => void onFile(event.target.files?.[0] ?? null)} />
                </label>
                <textarea
                  rows={2}
                  value={text}
                  placeholder={t.message}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      if (text.trim()) void send({ text });
                    }
                  }}
                  className="min-h-10 flex-1 resize-none rounded-2xl border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
                />
                <button type="button" className={cn(btnPrimary, "h-10 w-10 rounded-full px-0")} onClick={() => text.trim() && void send({ text })} aria-label={t.send}>
                  <Send className="sb-flip h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
              {clean ? null : (
                <textarea
                  rows={2}
                  value={transcript}
                  onChange={(event) => setTranscript(event.target.value)}
                  placeholder={t.voiceHint}
                  className="h-11 resize-none rounded-xl border border-border bg-surface px-2.5 py-1 text-[11px] leading-4 outline-none"
                />
              )}
            </div>
          }
        >
          {leadMessages.length === 0 ? <p className="m-auto px-6 text-center text-sm text-text-muted">{t.leadPhoneEmpty}</p> : null}
          {leadMessages.map((message) => {
            const role = leadRole(message, messages);
            const later = leadMessages.some((other) => other.direction === "in" && new Date(other.createdAt) > new Date(message.createdAt));
            return (
              <ChatBubble
                key={message.id}
                message={message}
                role={role}
                label={role === "ai" ? assistant : role === "agent" ? agentLabel(data?.conversation?.agent?.name || data?.conversation?.state.agentName || "Agent", arabic) : undefined}
                tick={tickFor(message, later)}
                draft={message.status === "draft"}
                notSent={t.notSent}
                sendFailed={t.sendFailed}
                originalDraft={t.originalDraft}
                earlier={t.earlier}
                outside={t.outsideWindow}
                voiceLabel={t.voiceNote}
              />
            );
          })}
          {quickLabels.length > 0 && !listOpen ? (
            <QuickReplies
              labels={quickLabels}
              onPick={(_label, index) => {
                const interactive = latestAction?.interactive;
                if (!interactive) return;
                if (interactive.kind === "buttons") {
                  const button = interactive.buttons[index];
                  if (button) void send({ selectionId: button.id, text: button.title });
                  return;
                }
                setListOpen(true);
              }}
            />
          ) : null}
          {listOpen && latestAction?.interactive?.kind === "list" ? (
            <QuickReplies
              labels={latestAction.interactive.sections.flatMap((section) => section.rows.map((row) => row.title)).slice(0, 3)}
              onPick={(label) => {
                const row = latestAction.interactive?.kind === "list" ? latestAction.interactive.sections.flatMap((section) => section.rows).find((item) => item.title === label) : undefined;
                if (row) void send({ selectionId: row.id, text: row.title });
              }}
            />
          ) : null}
          {busy ? <TypingDots label={assistant} /> : null}
        </Phone>

        <Phone
          title={selectedAgent?.name ?? t.agents}
          subtitle={selectedAgent?.phone ?? ""}
          initials={workspaceInitials(selectedAgent?.name ?? "AG")}
          extra={
            <select className="mt-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-text" value={selectedAgent?.id ?? ""} onChange={(event) => setAgentId(event.target.value)}>
              {(data?.agents ?? []).map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          }
          footer={
            <div className={cn("grid gap-1.5 border-t border-border bg-surface p-2", hasSlot ? "grid-cols-3" : "grid-cols-1")}>
              <button className={cn(btnSecondary, btnSm, "whitespace-nowrap px-1")} type="button" onClick={() => void agentAct("ack")}>
                {t.acknowledge}
              </button>
              {hasSlot ? (
                <>
                  <button className={cn(btnPrimary, btnSm, "whitespace-nowrap px-1")} type="button" onClick={() => void agentAct("confirm")}>
                    {t.confirmViewing}
                  </button>
                  <button className={cn(btnSecondary, btnSm, "whitespace-nowrap px-1 text-danger")} type="button" onClick={() => void agentAct("decline")}>
                    {t.decline}
                  </button>
                </>
              ) : null}
            </div>
          }
        >
          {agentMessages.length === 0 ? (
            clean ? (
              <p className="m-auto px-6 text-center text-[13px] text-text-muted/80">{t.noNewMessages}</p>
            ) : (
              <p className="m-auto px-6 text-center text-sm text-text-muted">{t.agentPhoneEmpty}</p>
            )
          ) : (
            agentMessages.map((message) => (
              <div key={message.id} className="contents">
                <ChatBubble
                  message={message}
                  role={message.direction === "in" ? "agent" : "in"}
                  label={message.direction === "in" ? agentLabel(selectedAgent?.name ?? "Agent", arabic) : undefined}
                  tick={message.direction === "in" ? "read" : "none"}
                  notSent={t.notSent}
                  sendFailed={t.sendFailed}
                  originalDraft={t.originalDraft}
                  earlier={t.earlier}
                  outside={t.outsideWindow}
                  voiceLabel={t.voiceNote}
                />
                {message.direction === "out" && message.interactive?.kind === "buttons" && message.id === agentMessages.at(-1)?.id ? (
                  <QuickReplies
                    labels={message.interactive.buttons
                      .filter((button) => hasSlot || (button.id !== "agent:confirm" && button.id !== "agent:decline"))
                      .map((button) => button.title)}
                    onPick={(_label, index) => {
                      const buttons = message.interactive?.kind === "buttons"
                        ? message.interactive.buttons.filter((button) => hasSlot || (button.id !== "agent:confirm" && button.id !== "agent:decline"))
                        : [];
                      const button = buttons[index];
                      if (!button) return;
                      if (button.id === "agent:ack") void agentAct("ack");
                      if (button.id === "agent:confirm" && hasSlot) void agentAct("confirm");
                      if (button.id === "agent:decline" && hasSlot) void agentAct("decline");
                    }}
                  />
                ) : null}
              </div>
            ))
          )}
          {data?.conversation?.slaAlertedAt && data.managerPhone.trim() ? (
            <div className="sb-system">{t.managerAlerted}</div>
          ) : null}
        </Phone>

        <Phone title={data?.settings.managerName ?? t.manager} subtitle={data?.managerPhone ?? ""} initials={workspaceInitials(data?.settings.managerName ?? "MG")}>
          {managerMessages.length === 0 ? (
            clean ? (
              <p className="m-auto px-4 text-center text-[13px] text-text-muted/80">{t.noNewMessages}</p>
            ) : (
              <p className="m-auto px-4 text-center text-sm text-text-muted">{t.managerPhoneEmpty}</p>
            )
          ) : (
            managerMessages.map((message) => (
              <ChatBubble key={message.id} message={message} role="in" notSent={t.notSent} sendFailed={t.sendFailed} originalDraft={t.originalDraft} earlier={t.earlier} outside={t.outsideWindow} voiceLabel={t.voiceNote} />
            ))
          )}
        </Phone>
      </div>

      {clean ? null : (
        <div className="flex shrink-0 flex-wrap gap-4 font-mono text-[12px] text-text-muted tabular-nums">
          <bdi lang="en" dir="ltr" className="sb-phone">
            {phone}
          </bdi>
          <span>
            {t.firstReply} {replyMs == null ? "—" : formatReplyTime(replyMs, locale).text}
          </span>
          <span>
            {t.thisChat} {formatChatCost(data?.costUsd ?? 0)}
          </span>
          <span>
            {t.route} {data?.conversation?.state.routeReason ?? "—"}
          </span>
          {data?.conversation?.slaAlertedAt ? <span className="font-semibold text-danger">{t.managerAlerted}</span> : null}
        </div>
      )}
    </div>
  );
}

function leadRole(message: ChatMessage, all: ChatMessage[]): BubbleRole {
  if (message.direction === "in") return "in";
  if (message.meta?.echo) return "agent";
  const agentOuts = all.filter((item) => item.audience === "agent" && item.direction === "out");
  if (agentOuts.some((agent) => agent.body === message.body && Math.abs(+new Date(agent.createdAt) - +new Date(message.createdAt)) < 8000)) return "agent";
  return "ai";
}

function tickFor(message: ChatMessage, laterInbound: boolean): Tick {
  if (
    message.direction !== "out" ||
    message.status === "draft" ||
    message.status === "sending" ||
    message.status === "failed" ||
    message.status === "not_sent" ||
    message.status === "window_closed" ||
    message.status === "internal" ||
    message.meta?.internal
  ) {
    return "none";
  }
  return laterInbound ? "read" : "sent";
}

function titles(interactive: Interactive): string[] {
  if (interactive.kind === "buttons") return interactive.buttons.map((button) => button.title);
  return [interactive.button];
}

function Phone({
  title,
  subtitle,
  initials,
  wide,
  extra,
  footer,
  children,
}: {
  title: string;
  subtitle: string;
  initials: string;
  wide?: boolean;
  extra?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  });
  return (
    <div className={cn("phone-bezel", wide && "lead")}>
      <div className="phone-screen">
        <div className="flex shrink-0 items-center gap-2.5 border-b border-border bg-surface px-3.5 py-2.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--sb-c-graphite)] text-[12px] font-semibold text-[var(--sb-c-chalk)]">{initials}</div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{title}</div>
            <div lang="en" dir="ltr" className="sb-phone truncate font-mono text-[11px] text-text-muted">
              <bdi>{subtitle}</bdi>
            </div>
            {extra}
          </div>
        </div>
        <div className="sb-thread min-h-0 flex-1 overflow-auto" ref={scroller}>
          {children}
        </div>
        {footer ? <div className="shrink-0">{footer}</div> : null}
      </div>
    </div>
  );
}
