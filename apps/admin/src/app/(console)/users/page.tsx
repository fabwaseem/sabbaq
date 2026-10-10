import { PageHeader } from "@/components/page-header";
import { alertText, badge, badgeDanger, btnPrimary, emptyCell, inputInline, tableWrap, tdClass, thClass } from "@/components/ui";
import { adminGet } from "@/lib/admin-fetch";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Row = { id: string; email: string; role: string; disabledAt: string | null; memberships: number };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : "";
  const loaded = await adminGet(`/v1/admin/users/index?q=${encodeURIComponent(q)}`);
  const rows = loaded.ok ? ((loaded.body as { users?: Row[] }).users ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <PageHeader kicker="Users" title="People" />
      <form method="get" className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Email" aria-label="Email" className={cn(inputInline, "w-64")} />
        <button type="submit" className={btnPrimary}>
          Search
        </button>
      </form>
      {loaded.ok ? null : <p className={alertText}>{loaded.error}</p>}
      <div className={tableWrap}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className={thClass}>Email</th>
              <th className={thClass}>Role</th>
              <th className={thClass}>Memberships</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3} className={emptyCell}>
                  No people
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="hover:bg-surface-sunken">
                  <td className={tdClass}>
                    <a href={`/users/${row.id}`}>{row.email}</a>
                    {row.disabledAt ? <span className={cn(badgeDanger, "ms-2")}>Disabled</span> : null}
                  </td>
                  <td className={tdClass}>
                    <span className={badge}>{row.role}</span>
                  </td>
                  <td className={cn(tdClass, "font-mono tabular-nums")}>{row.memberships}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
