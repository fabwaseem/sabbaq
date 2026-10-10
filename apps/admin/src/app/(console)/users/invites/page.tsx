import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; email: string; kind: string; usedAt: string | null; expiresAt: string };

export default async function InvitesPage() {
  const loaded = await adminGet("/v1/admin/invites/index");
  const rows = loaded.ok ? ((loaded.body as { invites?: Row[] }).invites ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Users</p>
        <h1 className="text-2xl font-semibold tracking-tight">Invites</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2 text-start">Email</th>
              <th className="px-3 py-2 text-start">Kind</th>
              <th className="px-3 py-2 text-start">Used</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={3} className="px-3 py-8 text-center text-muted-foreground">No invites</td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <td className="px-3 py-2">{row.email}</td>
                <td className="px-3 py-2">{row.kind}</td>
                <td className="px-3 py-2">{row.usedAt ? "used" : "open"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
