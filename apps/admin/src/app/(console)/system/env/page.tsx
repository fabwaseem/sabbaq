import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { name: string; value: string };

export default async function EnvPage() {
  const loaded = await adminGet("/v1/admin/system/env");
  const rows = loaded.ok ? ((loaded.body as { vars?: Row[] }).vars ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="sb-label">System</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Environment</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <ul className="text-sm">
        {rows.map((row) => <li key={row.name}>{row.name} · {row.value}</li>)}
      </ul>
    </section>
  );
}
