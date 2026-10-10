import { adminGet } from "@/lib/admin-fetch";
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
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">System</p>
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
      </div>
      <p className="text-sm">Funnel · created {funnelBody?.created ?? "—"} · started {funnelBody?.started ?? "—"} · active {funnelBody?.active ?? "—"}</p>
      {funnel.ok ? null : <p className="text-sm text-destructive">{funnel.error}</p>}
      <ul className="text-sm text-muted-foreground">{cohortRows.map((row) => <li key={row.week}>{row.week} · {row.signed} signed · {row.returned} returned</li>)}</ul>
      <ul className="text-sm text-muted-foreground">{channelRows.map((row) => <li key={row.channel}>{row.channel} · {row.count}</li>)}</ul>
      {leak.ok ? <ul className="text-sm text-muted-foreground">{leakRows.map((row) => <li key={row.name}>{row.name} · {row.leads} · {row.percent}%</li>)}</ul> : <p className="text-sm text-destructive">{leak.error}</p>}
      <form action={sendWeekly} className="flex gap-2 text-sm">
        <input name="workspaceId" placeholder="Workspace id" className="rounded-md border px-2 py-1" required />
        <input name="week" placeholder="YYYY-Www" className="rounded-md border px-2 py-1" />
        <button type="submit" className="rounded-md border px-2 py-1">Send weekly</button>
      </form>
    </section>
  );
}
