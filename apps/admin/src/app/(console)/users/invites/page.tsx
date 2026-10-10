import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; email: string; kind: string; usedAt: string | null; expiresAt: string };

export default async function InvitesPage() {
  const loaded = await adminGet("/v1/admin/invites/index");
  const rows = loaded.ok ? ((loaded.body as { invites?: Row[] }).invites ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <div>
        <p className="sb-label">Users</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Invites</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <div className="max-h-[min(720px,calc(100vh-220px))] overflow-auto rounded-lg border border-border bg-surface shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-text-muted">
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Email</th>
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Kind</th>
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Used</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={3} className="px-3 py-10 text-center text-sm text-text-muted">No invites</td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <td className="border-b border-border px-3 py-2 align-middle">{row.email}</td>
                <td className="border-b border-border px-3 py-2 align-middle">{row.kind}</td>
                <td className="border-b border-border px-3 py-2 align-middle">{row.usedAt ? "used" : "open"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
