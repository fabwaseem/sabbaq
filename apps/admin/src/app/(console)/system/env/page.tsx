import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { name: string; value: string };

export default async function EnvPage() {
  const loaded = await adminGet("/v1/admin/system/env");
  const rows = loaded.ok ? ((loaded.body as { vars?: Row[] }).vars ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">System</p>
        <h1 className="text-2xl font-semibold tracking-tight">Environment</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="text-sm">
        {rows.map((row) => <li key={row.name}>{row.name} · {row.value}</li>)}
      </ul>
    </section>
  );
}
