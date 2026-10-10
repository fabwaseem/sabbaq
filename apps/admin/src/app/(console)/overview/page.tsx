import { Stat, TimeSeries } from "@/components/charts";
import { PageHeader } from "@/components/page-header";
import { alertText, badgeDanger, badgeOk, card } from "@/components/ui";
import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Overview = {
  empty?: boolean;
  stale?: boolean;
  rollup?: { mrrUsd?: number; arrUsd?: number; leads?: number; aiCostUsd?: number; failedSends?: number; day?: string } | null;
  kills?: Record<string, boolean>;
  killUrl?: string;
};

export default async function OverviewPage() {
  const loaded = await adminGet("/v1/admin/overview");
  const body = loaded.ok ? (loaded.body as Overview) : null;
  const rollup = body?.rollup;
  const points = rollup?.day ? [{ label: String(rollup.day).slice(0, 10), value: rollup.leads ?? 0 }] : [];
  return (
    <section className="flex flex-col gap-4">
      <PageHeader kicker="Overview" title="Morning" />
      {loaded.ok ? null : <p className={alertText}>{loaded.error}</p>}
      {body?.empty ? <p className="rounded-lg border border-dashed border-border-strong bg-surface px-4 py-8 text-center text-sm text-text-muted">No rollup yet</p> : null}
      {body?.stale && !body.empty ? <p className={alertText}>Rollup is older than 36 hours.</p> : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="MRR" value={rollup?.mrrUsd ?? null} />
        <Stat label="ARR" value={rollup?.arrUsd ?? null} />
        <Stat label="Leads" value={rollup?.leads ?? null} />
        <Stat label="AI cost" value={rollup?.aiCostUsd ?? null} />
        <Stat label="Failed sends" value={rollup?.failedSends ?? null} />
      </div>
      <TimeSeries points={points} />
      {body?.killUrl ? (
        <section className={card + " p-4"}>
          <h2 className="sb-label">Kill switches</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {Object.entries(body.kills ?? {}).map(([key, on]) => (
              <li key={key} className={on ? badgeDanger : badgeOk}>
                {key} {on ? "on" : "off"}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
