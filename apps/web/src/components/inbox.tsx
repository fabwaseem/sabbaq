"use client";

import { paragraphDirection } from "@awwal/core/bidi";
import Link from "next/link";
import { useEffect, useState } from "react";
import { deskSend, usePoll } from "@/lib/use-poll";
import type { ChatMessage, ConversationSummary, Qualification } from "@/lib/types";
import { cn, formatDuration, statusLabel } from "@/lib/utils";
import { ChatBubble } from "./chat/chat-bubble";
import { QualifyGrid } from "./qualify";

interface Detail {
  id: string;
  leadPhone: string;
  leadName: string | null;
  status: string;
  language: string;
  summary: string;
  messages: ChatMessage[];
  state: {
    qualification: Qualification;
    viewing: { labelEn: string; status: string } | null;
    routeReason: string | null;
    handoffReason: string | null;
    agentName: string | null;
  };
  assignedAgent: { name: string; phone: string } | null;
  cost: { usd: number; aed: number; whatsappMessages: number; inputTokens: number; outputTokens: number };
  firstReplyAt: string | null;
  firstInboundAt: string | null;
}

export function Inbox() {
  const { data } = usePoll<ConversationSummary[]>("/api/desk/conversations", 1500);
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const leads = data ?? [];
  const current = selected ?? leads[0]?.id ?? null;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="grid lg:grid-cols-[340px_1fr] gap-4 min-h-[720px]">
      <section className="rounded-3xl bg-white border border-line overflow-hidden">
        <header className="px-4 py-3 border-b border-line flex items-baseline justify-between">
          <h1 className="font-display text-2xl text-navy">Inbox</h1>
          <span className="text-xs text-slate-500">{leads.length} leads</span>
        </header>
        <div className="max-h-[680px] overflow-auto">
          {leads.length === 0 ? (
            <p className="p-4 text-sm text-slate-600">
              No leads yet. Open Phones and send the Demo Tower enquiry.
            </p>
          ) : (
            leads.map((lead) => (
              <button
                key={lead.id}
                type="button"
                onClick={() => setSelected(lead.id)}
                className={cn(
                  "w-full text-left px-4 py-3 border-b border-line",
                  current === lead.id ? "bg-[#eef4fa]" : "hover:bg-sand",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{lead.leadName || lead.leadPhone}</span>
                  <Status status={lead.status} />
                </div>
                <div className="text-xs text-slate-500 mt-1 flex gap-2">
                  <span>{lead.language === "ar" ? "Arabic" : "English"}</span>
                  <span>{lead.agent?.name ?? "Unassigned"}</span>
                </div>
                <div
                  className="text-sm mt-1 line-clamp-2 text-slate-700"
                  dir={lead.lastMessage?.body ? paragraphDirection(lead.lastMessage.body) : "ltr"}
                >
                  {lead.lastMessage?.body}
                </div>
                <Timer lead={lead} now={now} />
              </button>
            ))
          )}
        </div>
      </section>
      {current ? <LeadPane id={current} /> : <div className="rounded-3xl bg-white border border-line" />}
    </div>
  );
}

function Timer({ lead, now }: { lead: ConversationSummary; now: number }) {
  if (lead.firstReplyMs != null) {
    const fast = lead.firstReplyMs < 5 * 60_000;
    return <div className={cn("text-xs mt-1 font-semibold", fast ? "text-good" : "text-bad")}>Replied in {formatDuration(lead.firstReplyMs)}</div>;
  }
  if (lead.waitingMs == null) return null;
  return <div className="text-xs mt-1 font-semibold text-bad">Waiting {formatDuration(lead.waitingMs + (now - Date.parse(lead.updatedAt) > 0 ? 0 : 0))}</div>;
}

function Status({ status }: { status: string }) {
  const tone =
    status === "viewing_booked"
      ? "bg-good text-white"
      : status === "handed_off"
        ? "bg-clay text-white"
        : status === "lost"
          ? "bg-slate-200 text-slate-600"
          : "bg-navy text-white";
  return <span className={cn("text-[10px] uppercase tracking-wide rounded-full px-2 py-0.5", tone)}>{statusLabel(status)}</span>;
}

function LeadPane({ id }: { id: string }) {
  const { data } = usePoll<Detail>(`/api/desk/conversations/${id}`, 1500);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reply, setReply] = useState("");
  if (!data) return <section className="rounded-3xl bg-white border border-line" />;
  const q = data.state.qualification;
  return (
    <section className="rounded-3xl bg-white border border-line grid lg:grid-cols-[1fr_300px] min-h-[680px]">
      <div className="flex flex-col border-r border-line">
        <header className="px-4 py-3 border-b border-line">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl text-navy">{data.leadName || data.leadPhone}</h2>
              <p className="text-sm text-slate-500">
                {data.language === "ar" ? "Arabic" : "English"} · {data.assignedAgent?.name ?? "Unassigned"}
                {data.state.routeReason ? ` · ${data.state.routeReason}` : ""}
              </p>
            </div>
            <Link href={`/leads/${data.id}`} className="text-sm text-navy underline">
              Open hand-off
            </Link>
          </div>
        </header>
        <div className="flex-1 overflow-auto p-4 flex flex-col gap-2 bg-[#f7f4ee]">
          {data.messages
            .filter((message) => message.audience === "lead")
            .map((message) => (
              <div key={message.id} className={cn("max-w-[80%] self-start", message.direction === "out" && "self-end")}>
                <ChatBubble message={message} mine={message.direction === "out"} />
                {message.status === "draft" ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <textarea
                      className="w-full rounded-lg border border-line p-2 text-sm"
                      value={drafts[message.id] ?? message.body}
                      onChange={(event) => setDrafts((prev) => ({ ...prev, [message.id]: event.target.value }))}
                    />
                    <button
                      type="button"
                      className="self-end rounded-full bg-navy text-white px-3 py-1 text-xs"
                      onClick={() =>
                        void deskSend(`/api/desk/conversations/${data.id}/approve`, "POST", {
                          messageId: message.id,
                          body: drafts[message.id] ?? message.body,
                        })
                      }
                    >
                      Approve and send
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
        </div>
        <form
          className="p-3 border-t border-line flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!reply.trim()) return;
            void deskSend(`/api/desk/conversations/${data.id}/reply`, "POST", { body: reply }).then(() => setReply(""));
          }}
        >
          <input
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            placeholder="Reply as the agent"
            className="flex-1 rounded-xl border border-line px-3 py-2"
          />
          <button className="rounded-xl bg-navy text-white px-3" type="submit">
            Send
          </button>
        </form>
      </div>
      <aside className="p-4 flex flex-col gap-4">
        <div>
          <h3 className="text-xs uppercase tracking-wide text-slate-500">Qualification</h3>
          <div className="mt-2">
            <QualifyGrid q={q} />
          </div>
        </div>
        <div>
          <h3 className="text-xs uppercase tracking-wide text-slate-500">Hand-off</h3>
          <p className="text-sm mt-1">{data.summary}</p>
          <p className="text-sm mt-2">
            Viewing: {data.state.viewing ? `${data.state.viewing.labelEn} (${data.state.viewing.status})` : "—"}
          </p>
        </div>
        <div className="text-xs text-slate-500">
          Est. cost AED {data.cost.aed.toFixed(2)} · {data.cost.whatsappMessages} WhatsApp msgs · {data.cost.inputTokens + data.cost.outputTokens} tokens
        </div>
        <div className="flex gap-2">
          <button type="button" className="rounded-full border border-line px-3 py-1 text-xs" onClick={() => void deskSend(`/api/desk/conversations/${data.id}/agent`, "POST", { action: "ack" })}>
            Acknowledge
          </button>
          <button type="button" className="rounded-full bg-good text-white px-3 py-1 text-xs" onClick={() => void deskSend(`/api/desk/conversations/${data.id}/agent`, "POST", { action: "confirm" })}>
            Confirm viewing
          </button>
        </div>
      </aside>
    </section>
  );
}
