import { Stat, TimeSeries } from "@/components/charts";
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
    <section className="flex flex-col gap-6">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Overview</p>
        <h1 className="text-2xl font-semibold tracking-tight">Morning</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      {body?.empty ? <p className="text-sm text-muted-foreground">No rollup yet</p> : null}
      {body?.stale && !body.empty ? <p className="text-sm text-destructive">Rollup is older than 36 hours.</p> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="MRR" value={rollup?.mrrUsd ?? null} />
        <Stat label="ARR" value={rollup?.arrUsd ?? null} />
        <Stat label="Leads" value={rollup?.leads ?? null} />
      </div>
      <TimeSeries points={points} />
      <div className="grid gap-3 sm:grid-cols-3">
        <TimeSeries points={rollup ? [{ label: "AI", value: rollup.aiCostUsd ?? 0 }] : []} />
        <TimeSeries points={rollup ? [{ label: "Failed", value: rollup.failedSends ?? 0 }] : []} />
        <TimeSeries points={points} />
      </div>
      {body?.killUrl ? (
        <ul className="flex flex-col gap-2 text-sm">
          {Object.entries(body.kills ?? {}).map(([key, on]) => (
            <li key={key}>
              {key} {on ? "on" : "off"}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
