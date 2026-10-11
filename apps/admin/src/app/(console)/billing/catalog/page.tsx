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
        <p className="sb-label">Billing</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Catalog</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <ul className="text-sm text-text-muted">
        {rows.map((row) => (
          <li key={`${row.plan}-${row.interval}`}>{row.plan} · {row.interval} · ${row.usd} · {row.aed} AED · {row.env} · {row.configured ? "set" : "unset"} · {row.priceId || "—"}</li>
        ))}
      </ul>
      <form action={retryCharge} className="flex gap-2 text-sm">
        <input name="id" placeholder="Failed charge" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Retry charge</button>
      </form>
      <form action={reconcileBilling}>
        <button type="submit" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden text-sm">Reconcile</button>
      </form>
    </section>
  );
}
