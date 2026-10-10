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
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Support</p>
        <h1 className="text-2xl font-semibold tracking-tight">Search</h1>
      </div>
      <form method="get" className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Phone or name" aria-label="Search conversations" className="h-9 rounded-md border border-input bg-card px-3" />
        <button type="submit" className="h-9 rounded-md bg-primary px-3 text-sm text-primary-foreground">Search</button>
      </form>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2 text-start">Name</th>
              <th className="px-3 py-2 text-start">Phone</th>
              <th className="px-3 py-2 text-start">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={3} className="px-3 py-8 text-center text-muted-foreground">No conversations</td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <td className="px-3 py-2"><a href={`/support/${row.id}`}>{row.leadName ?? row.id}</a></td>
                <td className="px-3 py-2">{row.leadPhone}</td>
                <td className="px-3 py-2">{row.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
