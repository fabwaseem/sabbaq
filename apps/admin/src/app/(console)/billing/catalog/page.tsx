import { adminGet } from "@/lib/admin-fetch";
import { reconcileBilling, retryCharge } from "./actions";

export const dynamic = "force-dynamic";

type Row = { plan: string; interval: string; usd: number; aed: number; env: string; configured: boolean; priceId: string };

export default async function CatalogPage() {
  const loaded = await adminGet("/v1/admin/billing/catalog");
  const rows = loaded.ok ? ((loaded.body as { rows?: Row[] }).rows ?? []) : [];
  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Billing</p>
        <h1 className="text-2xl font-semibold tracking-tight">Catalog</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="text-sm text-muted-foreground">
        {rows.map((row) => (
          <li key={`${row.plan}-${row.interval}`}>{row.plan} · {row.interval} · ${row.usd} · {row.aed} AED · {row.env} · {row.configured ? "set" : "unset"} · {row.priceId || "—"}</li>
        ))}
      </ul>
      <form action={retryCharge} className="flex gap-2 text-sm">
        <input name="id" placeholder="Failed charge" className="rounded-md border px-2 py-1" required />
        <button type="submit" className="rounded-md border px-2 py-1">Retry charge</button>
      </form>
      <form action={reconcileBilling}>
        <button type="submit" className="rounded-md border px-2 py-1 text-sm">Reconcile</button>
      </form>
    </section>
  );
}
