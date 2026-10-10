import { PageHeader } from "@/components/page-header";
import { alertText, badgeDanger, badgeOk, badgeWarn, card } from "@/components/ui";
import { adminGet } from "@/lib/admin-fetch";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Checks = Record<string, string>;

function tone(status: string): string {
  const value = status.toLowerCase();
  if (value === "ok" || value === "up" || value === "healthy" || value === "pass") return badgeOk;
  if (value === "warn" || value === "degraded") return badgeWarn;
  return badgeDanger;
}

export default async function SystemPage() {
  const health = await adminGet("/v1/admin/system/health");
  const version = await adminGet("/v1/admin/system/version");
  const checks = health.ok ? ((health.body as { checks?: Checks }).checks ?? {}) : {};
  const label = version.ok ? (version.body as { label?: string }).label : version.error;
  return (
    <section className="flex flex-col gap-4">
      <PageHeader kicker="System" title="Health" />
      <p className={cn(card, "px-4 py-3 font-mono text-sm")}>{label}</p>
      {health.ok ? null : <p className={alertText}>{health.error}</p>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(checks).map(([name, status]) => (
          <li key={name} className={cn(card, "flex items-center justify-between gap-3 px-4 py-3")}>
            <span className="text-sm font-medium">{name}</span>
            <span className={tone(status)}>{status}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
