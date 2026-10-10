import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; displayNumber: string | null; qualityRating: string | null; tokenHealth: string };

export default async function WhatsappNumbersPage() {
  const loaded = await adminGet("/v1/admin/whatsapp/numbers");
  const rows = loaded.ok ? ((loaded.body as { numbers?: Row[] }).numbers ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <div>
        <p className="sb-label">WhatsApp</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Numbers</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <div className="max-h-[min(720px,calc(100vh-220px))] overflow-auto rounded-lg border border-border bg-surface shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-text-muted">
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Number</th>
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Quality</th>
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Token</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={3} className="px-3 py-10 text-center text-sm text-text-muted">No numbers</td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <td className="border-b border-border px-3 py-2 align-middle">{row.displayNumber ?? "—"}</td>
                <td className="border-b border-border px-3 py-2 align-middle">{row.qualityRating ?? "—"}</td>
                <td className="border-b border-border px-3 py-2 align-middle">{row.tokenHealth}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
