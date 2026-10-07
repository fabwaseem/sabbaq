"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { reconcileOptimistic } from "@awwal/core/pending";
import { deskSend, usePoll } from "@/lib/use-poll";
import type { Agent, ChatMessage, Interactive, Qualification, Settings } from "@/lib/types";
import { cn, formatDuration, formatMoney, statusLabel } from "@/lib/utils";
import { ChatBubble } from "./chat/chat-bubble";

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
  { label: "1 · Enquiry", text: "Hi, is the 2-bed in Demo Tower, JVC still available?" },
  { label: "3 · Arabic", text: "ميزانيتي حوالي مليون ونص" },
  { label: "4 · Voice note", voice: true, transcript: "كاش، وخلال هذا الشهر، وللسكن" },
  { label: "Negotiate 1.1m", text: "Can you do 1.1m?" },
  { label: "Human", text: "Can I talk to a real person?" },
  { label: "Off topic", text: "What's the weather in Dubai tomorrow?" },
  { label: "Mortgage advice", text: "Which bank should I use and what interest rate can I get?" },
];

export function Simulator() {
  const [phone, setPhone] = useState("+971551000001");
  const [text, setText] = useState("");
  const [transcript, setTranscript] = useState("");
  const [agentId, setAgentId] = useState("agent_layla");
  const [listOpen, setListOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ChatMessage[]>([]);
  const { data } = usePoll<ThreadPayload>(`/api/desk/simulator/thread?phone=${encodeURIComponent(phone)}`, 1200);

  const serverMessages = data?.messages ?? [];
  const messages = [...serverMessages, ...reconcileOptimistic(pending, serverMessages)];
  const leadMessages = messages.filter((message) => message.audience === "lead");
  const selectedAgent = data?.agents.find((agent) => agent.id === agentId) ?? data?.agents[0];
  const agentMessages = messages.filter(
    (message) => message.audience === "agent" && (!selectedAgent || message.phone === selectedAgent.phone),
  );
  const managerMessages = messages.filter((message) => message.audience === "manager");
  const latestAction = [...leadMessages].reverse().find((message) => message.direction === "out" && message.interactive);
  const answeredAfter =
    latestAction &&
    leadMessages.some(
      (message) => message.direction === "in" && new Date(message.createdAt) > new Date(latestAction.createdAt),
    );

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
    setListOpen(false);
    try {
      await deskSend("/api/desk/simulator/inbound", "POST", { from: phone, ...partial });
    } catch {
      if (optimistic) setPending((current) => current.filter((item) => item.id !== optimistic.id));
    } finally {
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
    await deskSend(`/api/desk/conversations/${data.conversation.id}/agent`, "POST", { action });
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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-navy">Two phones, one desk</h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            The lead phone, the agent phone, and the manager alert all run on the same engine as the WhatsApp Cloud API.
            Buttons and lists are the real interactive messages.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-xs uppercase tracking-wide text-slate-500">SLA</span>
          {[
            [0.25, "15 sec"],
            [1, "1 min"],
            [10, "10 min"],
          ].map(([minutes, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => void setSla(Number(minutes))}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                data?.settings.slaMinutes === Number(minutes) ? "bg-navy text-white border-navy" : "bg-white border-line",
              )}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className="rounded-full bg-clay text-white px-3 py-1 text-sm"
            onClick={() => void deskSend("/api/desk/admin/sla-check", "POST")}
          >
            Check SLA now
          </button>
          <button
            type="button"
            className="rounded-full border border-line bg-white px-3 py-1 text-sm"
            onClick={() => {
              const suffix = String(Math.floor(1000000 + Math.random() * 8999999));
              setPhone(`+97155${suffix.slice(0, 7)}`);
            }}
          >
            New lead
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {LINES.map((line) => (
          <button
            key={line.label}
            type="button"
            disabled={busy}
            onClick={() =>
              void send(
                line.voice
                  ? { voice: true, transcript: line.transcript, text: "" }
                  : { text: line.text },
              )
            }
            className="rounded-full bg-white border border-line px-3 py-1 text-sm hover:border-navy"
          >
            {line.label}
          </button>
        ))}
      </div>

      <div className="flex gap-4 overflow-x-auto pb-4">
        <PhoneFrame
          tone="lead"
          title={data?.settings.brokerageName ?? "Brokerage"}
          subtitle={data?.conversation ? `${statusLabel(data.conversation.status)} · ${data.conversation.language === "ar" ? "Arabic" : "English"}` : phone}
          footer={
            <div className="flex flex-col gap-2">
              <div className="composer">
                <label className="grid place-items-center w-10 h-10 rounded-full bg-white text-navy cursor-pointer" title="Upload a voice note">
                  <span className="text-lg">🎤</span>
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(event) => void onFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                <textarea
                  rows={2}
                  value={text}
                  placeholder="Message"
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      if (text.trim()) void send({ text });
                    }
                  }}
                />
                <button className="send" type="button" onClick={() => text.trim() && void send({ text })}>
                  ➤
                </button>
              </div>
              <input
                value={transcript}
                onChange={(event) => setTranscript(event.target.value)}
                placeholder="Voice-note transcript, used when Gemini isn't connected"
                className="mx-2 mb-2 rounded-xl border-0 px-3 py-2 text-xs"
              />
            </div>
          }
        >
          {leadMessages.length === 0 ? (
            <p className="text-sm text-slate-500 m-auto text-center px-6">
              Send the enquiry. The reply should land in a second or two.
            </p>
          ) : null}
          {leadMessages.map((message) => (
            <Bubble key={message.id} message={message} mine={message.direction === "out"} />
          ))}
          {latestAction && !answeredAfter && latestAction.status !== "draft" && latestAction.interactive ? (
            <Actions
              interactive={latestAction.interactive}
              listOpen={listOpen}
              onToggleList={() => setListOpen((open) => !open)}
              onPick={(id, title) => void send({ selectionId: id, text: title })}
            />
          ) : null}
        </PhoneFrame>

        <PhoneFrame
          tone="agent"
          title={selectedAgent ? selectedAgent.name : "Agent"}
          subtitle={selectedAgent ? selectedAgent.phone : "No agent"}
          extra={
            <select
              className="mt-2 text-xs text-ink rounded-lg px-2 py-1"
              value={selectedAgent?.id ?? ""}
              onChange={(event) => setAgentId(event.target.value)}
            >
              {(data?.agents ?? []).map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          }
          footer={
            <div className="grid grid-cols-3 gap-2 p-2 bg-[#f0f2f5]">
              <button className="rounded-xl bg-white py-2 text-xs font-semibold text-navy" type="button" onClick={() => void agentAct("ack")}>
                Acknowledge
              </button>
              <button className="rounded-xl bg-good text-white py-2 text-xs font-semibold" type="button" onClick={() => void agentAct("confirm")}>
                Confirm viewing
              </button>
              <button className="rounded-xl bg-white py-2 text-xs font-semibold text-bad" type="button" onClick={() => void agentAct("decline")}>
                Decline slot
              </button>
            </div>
          }
        >
          {agentMessages.length === 0 ? (
            <p className="text-sm text-slate-500 m-auto text-center px-6">
              The hand-off card lands here when the lead is qualified, or immediately if a guardrail trips.
            </p>
          ) : (
            agentMessages.map((message) => (
              <div key={message.id} className="flex flex-col gap-1">
                <Bubble message={message} mine={message.direction === "out"} />
                {message.direction === "out" && message.interactive?.kind === "buttons" && message.id === agentMessages.at(-1)?.id ? (
                  <div className="wa-actions">
                    {message.interactive.buttons.map((button) => (
                      <button
                        key={button.id}
                        type="button"
                        onClick={() => {
                          if (button.id === "agent:ack") void agentAct("ack");
                          if (button.id === "agent:confirm") void agentAct("confirm");
                          if (button.id === "agent:decline") void agentAct("decline");
                        }}
                      >
                        {button.title}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))
          )}
          {data?.conversation?.handedOffAt && !data.conversation.agentAckAt ? (
            <p className="text-xs bg-gold/40 rounded-lg px-2 py-1 self-center">
              Manager alert if nobody picks this up. SLA is {data.settings.slaMinutes} min.
            </p>
          ) : null}
        </PhoneFrame>

        <PhoneFrame tone="manager" title={data?.settings.managerName ?? "Manager"} subtitle={data?.managerPhone ?? ""}>
          {managerMessages.length === 0 ? (
            <p className="text-sm text-slate-500 m-auto text-center px-4">
              Silent until the SLA passes with no acknowledgement. Set 15 seconds, hand the lead off, then wait or press Check SLA now.
            </p>
          ) : (
            managerMessages.map((message) => <Bubble key={message.id} message={message} mine={message.direction === "out"} />)
          )}
        </PhoneFrame>
      </div>

      <div className="flex flex-wrap gap-4 text-sm text-slate-600">
        <span>Lead {phone}</span>
        <span>First reply {replyMs == null ? "—" : formatDuration(replyMs)}</span>
        <span>
          This chat ≈ {formatMoney((data?.costUsd ?? 0) * 3.6725)} · USD {(data?.costUsd ?? 0).toFixed(4)}
        </span>
        <span>Route {data?.conversation?.state.routeReason ?? "—"}</span>
        {data?.conversation?.slaAlertedAt ? <span className="text-bad font-semibold">Manager alerted</span> : null}
      </div>
    </div>
  );
}

function PhoneFrame({
  tone,
  title,
  subtitle,
  extra,
  footer,
  children,
}: {
  tone: "lead" | "agent" | "manager";
  title: string;
  subtitle: string;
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
    <div className={cn("phone", tone === "lead" && "lead")}>
      <div className="phone-screen">
        <div className={cn("wa-head", tone)}>
          <div className="wa-avatar">{title.slice(0, 1)}</div>
          <div className="min-w-0">
            <div className="font-semibold truncate">{title}</div>
            <div className="text-[11px] opacity-80 truncate">{subtitle}</div>
            {extra}
          </div>
        </div>
        <div className="wa-thread" ref={scroller}>
          {children}
        </div>
        {footer}
      </div>
    </div>
  );
}

function Bubble({ message, mine }: { message: ChatMessage; mine: boolean }) {
  return <ChatBubble message={message} mine={mine} />;
}

function Actions({
  interactive,
  listOpen,
  onToggleList,
  onPick,
}: {
  interactive: Interactive;
  listOpen: boolean;
  onToggleList: () => void;
  onPick: (id: string, title: string) => void;
}) {
  if (interactive.kind === "buttons") {
    return (
      <div className="wa-actions">
        {interactive.buttons.map((button) => (
          <button key={button.id} type="button" onClick={() => onPick(button.id, button.title)}>
            {button.title}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="wa-list">
      <button type="button" onClick={onToggleList}>
        {interactive.button}
      </button>
      {listOpen
        ? interactive.sections.flatMap((section) =>
            section.rows.map((row) => (
              <button key={row.id} type="button" onClick={() => onPick(row.id, row.title)}>
                {row.title}
              </button>
            )),
          )
        : null}
    </div>
  );
}
