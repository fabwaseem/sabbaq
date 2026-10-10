import type { ReactNode } from "react";
import { PageHeader } from "@/components/page-header";
import { alertText, btnSecondary, card, emptyCell, inputInline, statCard, tableWrap, tdClass, thClass } from "@/components/ui";
import { adminGet } from "@/lib/admin-fetch";
import { cn } from "@/lib/utils";
import { sendWeekly } from "./actions";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const [funnel, cohort, channels, leak] = await Promise.all([
    adminGet("/v1/admin/reports/funnel"),
    adminGet("/v1/admin/reports/cohort"),
    adminGet("/v1/admin/reports/channels"),
    adminGet("/v1/admin/reports/leak"),
  ]);
  const funnelBody = funnel.ok ? (funnel.body as { created?: number; started?: number; active?: number }) : null;
  const cohortRows = cohort.ok ? ((cohort.body as { rows?: Array<{ week: string; signed: number; returned: number }> }).rows ?? []) : [];
  const channelRows = channels.ok ? ((channels.body as { rows?: Array<{ channel: string; count: number }> }).rows ?? []) : [];
  const leakRows = leak.ok ? ((leak.body as { rows?: Array<{ name: string; leads: number; percent: number }> }).rows ?? []) : [];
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
