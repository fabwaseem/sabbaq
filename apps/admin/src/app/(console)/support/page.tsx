import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; leadName: string | null; leadPhone: string; status: string; workspaceId: string };

export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : "";
  const loaded = await adminGet(`/v1/admin/support/conversations?q=${encodeURIComponent(q)}`);
  const rows = loaded.ok ? ((loaded.body as { conversations?: Row[] }).conversations ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <div>
        <p className="sb-label">Support</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Search</p>
      </div>
      <form method="get" className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Phone or name" aria-label="Search conversations" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <button type="submit" className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-accent px-3.5 text-sm font-medium text-accent-fg">Search</button>
      </form>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <div className="max-h-[min(720px,calc(100vh-220px))] overflow-auto rounded-lg border border-border bg-surface shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-text-muted">
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Name</th>
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Phone</th>
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={3} className="px-3 py-10 text-center text-sm text-text-muted">No conversations</td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <td className="border-b border-border px-3 py-2 align-middle"><a href={`/support/${row.id}`}>{row.leadName ?? row.id}</a></td>
                <td className="border-b border-border px-3 py-2 align-middle">{row.leadPhone}</td>
                <td className="border-b border-border px-3 py-2 align-middle">{row.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
