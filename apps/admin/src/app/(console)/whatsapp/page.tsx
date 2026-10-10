import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; displayNumber: string | null; qualityRating: string | null; tokenHealth: string };

export default async function WhatsappNumbersPage() {
  const loaded = await adminGet("/v1/admin/whatsapp/numbers");
  const rows = loaded.ok ? ((loaded.body as { numbers?: Row[] }).numbers ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">WhatsApp</p>
        <h1 className="text-2xl font-semibold tracking-tight">Numbers</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2 text-start">Number</th>
              <th className="px-3 py-2 text-start">Quality</th>
              <th className="px-3 py-2 text-start">Token</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={3} className="px-3 py-8 text-center text-muted-foreground">No numbers</td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <td className="px-3 py-2">{row.displayNumber ?? "—"}</td>
                <td className="px-3 py-2">{row.qualityRating ?? "—"}</td>
                <td className="px-3 py-2">{row.tokenHealth}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
