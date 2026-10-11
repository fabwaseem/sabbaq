import type { ReactNode } from "react";
import { PageHeader } from "@/components/page-header";
import { alertText, btnSecondary, card, emptyCell, inputInline, statCard, tableWrap, tdClass, thClass } from "@/components/ui";
import { adminGet } from "@/lib/admin-fetch";
import { cn } from "@/lib/utils";
import { sendWeekly } from "./actions";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ workspaceId?: string; from?: string; to?: string; source?: string }>;
}) {
  const query = await searchParams;
  const workspaceId = query.workspaceId?.trim() ?? "";
  const agentParams = new URLSearchParams();
  if (workspaceId) agentParams.set("workspaceId", workspaceId);
  if (query.from?.trim()) agentParams.set("from", query.from.trim());
  if (query.to?.trim()) agentParams.set("to", query.to.trim());
  if (query.source?.trim()) agentParams.set("source", query.source.trim());
  const [funnel, cohort, channels, leak, agents] = await Promise.all([
    adminGet("/v1/admin/reports/funnel"),
    adminGet("/v1/admin/reports/cohort"),
    adminGet("/v1/admin/reports/channels"),
    adminGet("/v1/admin/reports/leak"),
    workspaceId ? adminGet(`/v1/admin/reports/agents?${agentParams}`) : Promise.resolve(null),
  ]);
  const funnelBody = funnel.ok ? (funnel.body as { created?: number; started?: number; active?: number }) : null;
  const cohortRows = cohort.ok ? ((cohort.body as { rows?: Array<{ week: string; signed: number; returned: number }> }).rows ?? []) : [];
  const channelRows = channels.ok ? ((channels.body as { rows?: Array<{ channel: string; count: number }> }).rows ?? []) : [];
  const leakRows = leak.ok ? ((leak.body as { rows?: Array<{ name: string; leads: number; percent: number }> }).rows ?? []) : [];
  const agentBody = agents?.ok ? (agents.body as { report?: AgentReplyReport }).report : undefined;
  const agentRows = agentBody ? [...agentBody.agents, agentBody.totals] : [];
  return (
    <section className="flex flex-col gap-4">
      <PageHeader kicker="Reports" title="Reports" />
      {funnel.ok ? null : <p className={alertText}>{funnel.error}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={statCard}>
          <div className="sb-label">Created</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{funnelBody?.created ?? "—"}</div>
        </div>
        <div className={statCard}>
          <div className="sb-label">Started</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{funnelBody?.started ?? "—"}</div>
        </div>
        <div className={statCard}>
          <div className="sb-label">Active</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{funnelBody?.active ?? "—"}</div>
        </div>
      </div>
      <div className="grid gap-3 xl:grid-cols-3">
        <ReportTable title="Cohort" headers={["Week", "Signed", "Returned"]} empty="No cohort rows">
          {cohortRows.map((row) => (
            <tr key={row.week}>
              <td className={cn(tdClass, "font-mono")}>{row.week}</td>
              <td className={cn(tdClass, "font-mono tabular-nums")}>{row.signed}</td>
              <td className={cn(tdClass, "font-mono tabular-nums")}>{row.returned}</td>
            </tr>
          ))}
        </ReportTable>
        <ReportTable title="Channels" headers={["Channel", "Count"]} empty="No channels">
          {channelRows.map((row) => (
            <tr key={row.channel}>
              <td className={tdClass}>{row.channel}</td>
              <td className={cn(tdClass, "font-mono tabular-nums")}>{row.count}</td>
            </tr>
          ))}
        </ReportTable>
        <ReportTable title="Leak" headers={["Name", "Leads", "Percent"]} empty={leak.ok ? "No leak rows" : leak.error}>
          {leakRows.map((row) => (
            <tr key={row.name}>
              <td className={tdClass}>{row.name}</td>
              <td className={cn(tdClass, "font-mono tabular-nums")}>{row.leads}</td>
              <td className={cn(tdClass, "font-mono tabular-nums")}>{row.percent}%</td>
            </tr>
          ))}
        </ReportTable>
      </div>
      <section className={cn(card, "flex flex-col gap-3 p-4")}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Reply times</h2>
            <p className="max-w-3xl text-sm text-text-muted">
              Sabbaq&apos;s own figures. The share inside four hours is not Bayut&apos;s Responsive Broker score, and the response rate is not a Property Finder SuperAgent score.
            </p>
          </div>
          {workspaceId ? (
            <a className={btnSecondary} href={`/reports/export?${agentParams}`}>
              Download CSV
            </a>
          ) : null}
        </div>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label className="text-[13px] font-medium">
            Workspace id
            <input name="workspaceId" defaultValue={workspaceId} placeholder="Workspace id" className={cn(inputInline, "mt-1 w-56")} required />
          </label>
          <label className="text-[13px] font-medium">
            From
            <input name="from" type="date" defaultValue={query.from ?? ""} className={cn(inputInline, "mt-1 w-40")} />
          </label>
          <label className="text-[13px] font-medium">
            To
            <input name="to" type="date" defaultValue={query.to ?? ""} className={cn(inputInline, "mt-1 w-40")} />
          </label>
          <label className="text-[13px] font-medium">
            Source
            <select name="source" defaultValue={query.source ?? ""} className={cn(inputInline, "mt-1 w-44")}>
              <option value="">All sources</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="property_finder">Property Finder</option>
              <option value="bayut">Bayut</option>
              <option value="dubizzle">Dubizzle</option>
            </select>
          </label>
          <button type="submit" className={btnSecondary}>
            Show
          </button>
        </form>
        {agents && !agents.ok ? <p className={alertText}>{agents.error}</p> : null}
        <div className={tableWrap}>
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                {["Agent", "Leads", "Median", "p90", "Under 5 min", "Within 4 hours", "Response rate"].map((header) => (
                  <th key={header} className={thClass}>
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {agentRows.length ? (
                agentRows.map((row) => (
                  <tr key={row.agentId || row.agentName}>
                    <td className={tdClass}>{row.agentName}</td>
                    <td className={cn(tdClass, "font-mono tabular-nums")}>{row.leads}</td>
                    <td className={cn(tdClass, "font-mono tabular-nums")}>{formatMs(row.medianFirstReplyMs)}</td>
                    <td className={cn(tdClass, "font-mono tabular-nums")}>{formatMs(row.p90FirstReplyMs)}</td>
                    <td className={cn(tdClass, "font-mono tabular-nums")}>{formatPct(row.underFiveMinPct)}</td>
                    <td className={cn(tdClass, "font-mono tabular-nums")}>{formatPct(row.withinFourHoursPct)}</td>
                    <td className={cn(tdClass, "font-mono tabular-nums")}>{formatPct(row.responseRatePct)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className={emptyCell}>
                    {workspaceId ? "No leads" : "Enter a workspace id"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      <form action={sendWeekly} className={cn(card, "flex flex-wrap items-end gap-2 p-4")}>
        <label className="text-[13px] font-medium">
          Workspace id
          <input name="workspaceId" placeholder="Workspace id" className={cn(inputInline, "mt-1 w-56")} required />
        </label>
        <label className="text-[13px] font-medium">
          Week
          <input name="week" placeholder="YYYY-Www" className={cn(inputInline, "mt-1 w-36")} />
        </label>
        <button type="submit" className={btnSecondary}>
          Send weekly
        </button>
      </form>
    </section>
  );
}

interface AgentReplyRow {
  agentId: string;
  agentName: string;
  leads: number;
  medianFirstReplyMs: number | null;
  p90FirstReplyMs: number | null;
  underFiveMinPct: number | null;
  withinFourHoursPct: number | null;
  responseRatePct: number | null;
}

interface AgentReplyReport {
  agents: AgentReplyRow[];
  totals: AgentReplyRow;
}

function formatMs(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min`;
  const hours = ms / 3_600_000;
  return `${hours >= 10 ? Math.round(hours) : hours.toFixed(1)} h`;
}

function formatPct(value: number | null): string {
  if (value == null) return "—";
  return `${Math.round(value)}%`;
}

function ReportTable({ title, headers, empty, children }: { title: string; headers: string[]; empty: string; children: ReactNode }) {
  const rows = Array.isArray(children) ? children : [children];
  const filled = rows.some(Boolean);
  return (
    <section className="flex flex-col gap-2">
      <h2 className="sb-label">{title}</h2>
      <div className={tableWrap}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              {headers.map((header) => (
                <th key={header} className={thClass}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filled ? (
              children
            ) : (
              <tr>
                <td colSpan={headers.length} className={emptyCell}>
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
