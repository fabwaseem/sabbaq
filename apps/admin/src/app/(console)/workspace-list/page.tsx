import { PageHeader } from "@/components/page-header";
import { alertText, badge, badgeDanger, badgeOk, badgeWarn, btnPrimary, emptyCell, inputInline, tableWrap, tdClass, thClass } from "@/components/ui";
import { adminGet } from "@/lib/admin-fetch";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Row = { id: string; slug: string; name: string; plan: string | null; billingStatus: string | null };

function billingBadge(status: string | null): string {
  if (status === "active") return badgeOk;
  if (status === "trialing") return badgeWarn;
  if (status === "past_due" || status === "paused" || status === "canceled") return badgeDanger;
  return badge;
}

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
      <PageHeader kicker="Workspaces" title="All workspaces" />
      <form method="get" className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search" aria-label="Search" className={cn(inputInline, "w-56")} />
        <input name="billingStatus" defaultValue={billingStatus} placeholder="Billing status" aria-label="Billing status" className={cn(inputInline, "w-44")} />
        <button type="submit" className={btnPrimary}>
          Filter
        </button>
      </form>
      {loaded.ok ? null : <p className={alertText}>{loaded.error}</p>}
      <div className={tableWrap}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Slug</th>
              <th className={thClass}>Plan</th>
              <th className={thClass}>Billing</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className={emptyCell}>
                  No workspaces
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="hover:bg-surface-sunken">
                  <td className={tdClass}>
                    <a className="font-medium text-text" href={`/workspaces/${row.id}`}>
                      {row.name}
                    </a>
                  </td>
                  <td className={cn(tdClass, "font-mono text-[13px]")}>{row.slug}</td>
                  <td className={tdClass}>{row.plan ?? "—"}</td>
                  <td className={tdClass}>
                    <span className={billingBadge(row.billingStatus)}>{row.billingStatus ?? "—"}</span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
