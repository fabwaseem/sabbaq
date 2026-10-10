import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Checks = Record<string, string>;

export default async function SystemPage() {
  const health = await adminGet("/v1/admin/system/health");
  const version = await adminGet("/v1/admin/system/version");
  const checks = health.ok ? ((health.body as { checks?: Checks }).checks ?? {}) : {};
  const label = version.ok ? (version.body as { label?: string }).label : version.error;
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">System</p>
        <h1 className="text-2xl font-semibold tracking-tight">Health</h1>
      </div>
      <p className="text-sm text-muted-foreground">{label}</p>
      {health.ok ? null : <p className="text-sm text-destructive">{health.error}</p>}
      <ul className="grid gap-2 text-sm sm:grid-cols-2">
        {Object.entries(checks).map(([name, status]) => (
          <li key={name} className="rounded-md border px-3 py-2">{name} · {status}</li>
        ))}
      </ul>
    </section>
  );
}
