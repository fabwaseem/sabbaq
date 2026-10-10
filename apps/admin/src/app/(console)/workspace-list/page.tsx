import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; slug: string; name: string; plan: string | null; billingStatus: string | null };

export default async function WorkspaceListPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const billingStatus = typeof params.billingStatus === "string" ? params.billingStatus : "";
  const q = typeof params.q === "string" ? params.q : "";
  const search = new URLSearchParams();
  if (billingStatus) search.set("billingStatus", billingStatus);
  if (q) search.set("q", q);
  const loaded = await adminGet(`/v1/admin/workspaces/index?${search.toString()}`);
  const rows = loaded.ok ? (((loaded.body as { workspaces?: Row[] }).workspaces) ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Workspaces</p>
        <h1 className="text-2xl font-semibold tracking-tight">All workspaces</h1>
      </div>
      <form method="get" className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search" aria-label="Search" className="h-9 rounded-md border border-input bg-card px-3" />
        <input name="billingStatus" defaultValue={billingStatus} placeholder="Billing status" aria-label="Billing status" className="h-9 rounded-md border border-input bg-card px-3" />
        <button type="submit" className="h-9 rounded-md bg-primary px-3 text-sm text-primary-foreground">Filter</button>
      </form>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-start text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2 text-start">Name</th>
              <th className="px-3 py-2 text-start">Slug</th>
              <th className="px-3 py-2 text-start">Plan</th>
              <th className="px-3 py-2 text-start">Billing</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">No workspaces</td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-2"><a className="text-foreground" href={`/workspaces/${row.id}`}>{row.name}</a></td>
                  <td className="px-3 py-2">{row.slug}</td>
                  <td className="px-3 py-2">{row.plan ?? "—"}</td>
                  <td className="px-3 py-2">{row.billingStatus ?? "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
