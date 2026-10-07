"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { usePoll } from "@/lib/use-poll";
import type { ChatMessage, Qualification } from "@/lib/types";
import { paragraphDirection } from "@awwal/core/bidi";
import { formatDuration, statusLabel } from "@/lib/utils";
import { QualifyGrid } from "@/components/qualify";

interface Detail {
  id: string;
  leadPhone: string;
  status: string;
  language: string;
  summary: string;
  messages: ChatMessage[];
  state: {
    qualification: Qualification;
    viewing: { labelEn: string; labelAr: string; status: string } | null;
    routeReason: string | null;
    handoffReason: string | null;
    agentName: string | null;
    offeredListingRefs: string[];
  };
  assignedAgent: { name: string; phone: string } | null;
  cost: { usd: number; aed: number; whatsappMessages: number; inputTokens: number; outputTokens: number };
  firstInboundAt: string | null;
  firstReplyAt: string | null;
  handedOffAt: string | null;
}

export default function LeadPage() {
  const params = useParams<{ id: string }>();
  const { data } = usePoll<Detail>(params.id ? `/api/desk/conversations/${params.id}` : null, 2000);
  if (!data) return <p className="text-sm text-slate-500">Loading the lead…</p>;
  const reply =
    data.firstInboundAt && data.firstReplyAt
      ? new Date(data.firstReplyAt).getTime() - new Date(data.firstInboundAt).getTime()
      : null;
  const card = data.messages.filter((message) => message.audience === "agent" && message.direction === "out").at(-1);
  return (
    <div className="grid lg:grid-cols-[1.1fr_0.9fr] gap-4">
      <article className="rounded-3xl bg-white border border-line p-6">
        <Link href="/" className="text-sm text-navy">
          Back to inbox
        </Link>
        <p className="text-xs uppercase tracking-[0.18em] text-clay mt-4">Hand-off summary</p>
        <h1 className="font-display text-4xl text-navy mt-1">{data.leadPhone}</h1>
        <p className="mt-2 text-sm">
          {statusLabel(data.status)} · {data.language === "ar" ? "Arabic" : "English"} · {data.assignedAgent?.name ?? "Unassigned"}
          {data.state.routeReason ? ` · ${data.state.routeReason}` : ""}
        </p>
        <p className="mt-4 text-lg">{data.summary}</p>
        <div className="mt-4">
          <QualifyGrid q={data.state.qualification} />
        </div>
        <p className="mt-4 text-sm">
          First reply: <b>{formatDuration(reply)}</b>
        </p>
        <p className="text-sm">
          Viewing: {data.state.viewing ? `${data.state.viewing.labelEn} — ${data.state.viewing.status}` : "Not requested"}
        </p>
        <p className="text-sm">Listings offered: {data.state.offeredListingRefs.join(", ") || "—"}</p>
        <p className="text-xs text-slate-500 mt-4">
          AED {data.cost.aed.toFixed(3)} estimated · {data.cost.whatsappMessages} service messages · {data.cost.inputTokens} in / {data.cost.outputTokens} out tokens
        </p>
      </article>
      <article className="rounded-3xl bg-[#075e54] text-white p-6">
        <p className="text-xs uppercase tracking-wide opacity-80">Agent WhatsApp card</p>
        <h2 className="font-display text-3xl mt-2">{data.assignedAgent?.name ?? "Waiting for a route"}</h2>
        <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed bg-black/15 rounded-2xl p-4" dir={card ? paragraphDirection(card.body) : "ltr"}>
          {card?.body ?? "No hand-off card yet."}
        </pre>
      </article>
    </div>
  );
}
