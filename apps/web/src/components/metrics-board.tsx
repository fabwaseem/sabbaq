"use client";

import { useEffect, useState } from "react";
import { deskSend, usePoll } from "@/lib/use-poll";
import { formatDuration, formatMoney, statusLabel } from "@/lib/utils";

interface Metrics {
  before: {
    medianMinutes: number;
    unansweredPct: number;
    slowPct: number;
    leadsPerMonth: number;
    costPerLeadAed: number;
    leakageAed: number;
  };
  after: {
    leads: number;
    medianFirstReplyMs: number | null;
    noReplyPct: number;
    slowPct: number;
    answeredUnderFiveMinPct: number;
    viewingsBooked: number;
    byStatus: Record<string, number>;
    leakageAed: number;
  };
  recoveredAed: number;
}

export function MetricsBoard() {
  const { data } = usePoll<Metrics>("/api/desk/metrics", 2000);
  const [form, setForm] = useState<Metrics["before"] | null>(null);

  useEffect(() => {
    if (data && !form) setForm(data.before);
  }, [data, form]);

  async function save(next: Metrics["before"]) {
    setForm(next);
    await deskSend("/api/desk/settings", "PUT", {
      beforeMedianMinutes: next.medianMinutes,
      beforeUnansweredPct: next.unansweredPct,
      beforeSlowPct: next.slowPct,
      beforeLeadsPerMonth: next.leadsPerMonth,
      beforeCostPerLeadAed: next.costPerLeadAed,
    });
  }

  if (!data || !form) return <p className="text-sm text-slate-500">Loading the report…</p>;
  const afterMedian =
    data.after.medianFirstReplyMs == null ? "—" : formatDuration(data.after.medianFirstReplyMs);
  const maxBar = Math.max(form.medianMinutes, 5, data.after.medianFirstReplyMs ? data.after.medianFirstReplyMs / 60000 : 0.2);

  return (
    <article className="rounded-3xl bg-white border border-line overflow-hidden">
      <header className="px-6 py-5 border-b-[3px] border-navy flex justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl text-navy">Lead Leak Report</h1>
          <p className="text-sm text-slate-600">Before is what you type from the test. After is this desk.</p>
        </div>
        <span className="self-start rounded bg-clay text-white text-[11px] font-bold tracking-wide px-2 py-1">LIVE COMPARISON</span>
      </header>
      <div className="px-6 py-4 bg-navy text-white text-lg">
        Same enquiries, answered in <b className="text-gold">{afterMedian}</b> instead of{" "}
        <b className="text-gold">{form.medianMinutes} min</b>. Unanswered goes from{" "}
        <b className="text-gold">{form.unansweredPct}%</b> to <b className="text-gold">{data.after.noReplyPct.toFixed(0)}%</b>.
      </div>
      <div className="grid md:grid-cols-4 gap-3 p-6">
        <Kpi label="Median first reply · before" value={`${form.medianMinutes} min`} bad />
        <Kpi label="Median first reply · after" value={afterMedian} />
        <Kpi label="No reply · before" value={`${form.unansweredPct}%`} bad />
        <Kpi label="No reply · after" value={`${data.after.noReplyPct.toFixed(0)}%`} />
        <Kpi label="Answered under 5 min" value={`${data.after.answeredUnderFiveMinPct.toFixed(0)}%`} />
        <Kpi label="Viewings booked" value={String(data.after.viewingsBooked)} />
        <Kpi label="Leads in this desk" value={String(data.after.leads)} />
        <Kpi label="Spend at risk recovered" value={formatMoney(data.recoveredAed)} />
      </div>
      <div className="grid lg:grid-cols-2 gap-8 px-6 pb-6">
        <div>
          <h2 className="text-navy font-semibold border-b border-line pb-1">How you compare</h2>
          <Bar label="Target" detail="5 min" width={(5 / maxBar) * 100} color="#1e8449" />
          <Bar
            label="This desk"
            detail={afterMedian}
            width={((data.after.medianFirstReplyMs ?? 0) / 60000 / maxBar) * 100}
            color="#1e8449"
          />
          <Bar label="Before" detail={`${form.medianMinutes} min`} width={(form.medianMinutes / maxBar) * 100} color="#c0392b" />
          <h2 className="text-navy font-semibold border-b border-line pb-1 mt-4">Leads by status</h2>
          <ul className="mt-2 text-sm">
            {Object.entries(data.after.byStatus)
              .sort(([a], [b]) => statusRank(a) - statusRank(b))
              .map(([status, count]) => (
              <li key={status} className="flex justify-between border-b border-line py-1">
                <span>{statusLabel(status)}</span>
                <b>{count}</b>
              </li>
            ))}
            {Object.keys(data.after.byStatus).length === 0 ? <li className="text-slate-500">No leads yet.</li> : null}
          </ul>
        </div>
        <div>
          <h2 className="text-navy font-semibold border-b border-line pb-1">Estimated monthly leakage</h2>
          <p className="text-xs text-slate-500 mt-1">Type their numbers on the call. Lead spend at risk = leads × (no-reply + slow share) × cost per lead.</p>
          <label className="block text-sm mt-3">
            Portal leads / month
            <input className="mt-1 w-full rounded-lg border border-line px-2 py-1" type="number" value={form.leadsPerMonth} onChange={(event) => void save({ ...form, leadsPerMonth: Number(event.target.value) })} />
          </label>
          <label className="block text-sm mt-3">
            Before median reply (minutes)
            <input className="mt-1 w-full rounded-lg border border-line px-2 py-1" type="number" value={form.medianMinutes} onChange={(event) => void save({ ...form, medianMinutes: Number(event.target.value) })} />
          </label>
          <label className="block text-sm mt-3">
            Share with no reply (%)
            <input className="mt-1 w-full rounded-lg border border-line px-2 py-1" type="number" value={form.unansweredPct} onChange={(event) => void save({ ...form, unansweredPct: Number(event.target.value) })} />
          </label>
          <label className="block text-sm mt-3">
            Share answered after 60 min (%)
            <input className="mt-1 w-full rounded-lg border border-line px-2 py-1" type="number" value={form.slowPct} onChange={(event) => void save({ ...form, slowPct: Number(event.target.value) })} />
          </label>
          <label className="block text-sm mt-3">
            Cost per portal lead (AED)
            <input className="mt-1 w-full rounded-lg border border-line px-2 py-1" type="number" value={form.costPerLeadAed} onChange={(event) => void save({ ...form, costPerLeadAed: Number(event.target.value) })} />
          </label>
          <div className="mt-4 flex justify-between items-end">
            <span className="text-sm">Before · lead spend at risk</span>
            <b className="text-2xl text-bad">{formatMoney(data.before.leakageAed)}</b>
          </div>
          <div className="mt-2 flex justify-between items-end">
            <span className="text-sm">After · same volume, this desk&apos;s rates</span>
            <b className="text-2xl text-good">{formatMoney(data.after.leakageAed)}</b>
          </div>
        </div>
      </div>
    </article>
  );
}

const STATUS_RANK = ["new", "qualifying", "qualified", "handed_off", "viewing_booked", "lost"];

function statusRank(status: string): number {
  const index = STATUS_RANK.indexOf(status);
  return index === -1 ? STATUS_RANK.length : index;
}

function Kpi({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-[#f7f9fc] p-3">
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`text-2xl font-extrabold mt-1 ${bad ? "kpi-bad" : "kpi-good"}`}>{value}</div>
    </div>
  );
}

function Bar({ label, detail, width, color }: { label: string; detail: string; width: number; color: string }) {
  return (
    <div className="mt-3">
      <div className="text-xs flex justify-between">
        <span>{label}</span>
        <span>{detail}</span>
      </div>
      <div className="h-3 bg-[#e9eff7] rounded-full mt-1 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, width))}%`, background: color }} />
      </div>
    </div>
  );
}
