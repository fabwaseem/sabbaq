import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; workspaceId: string | null; kind: string; status: string; amountUsd: number | null };

export default async function TransactionsPage() {
  const loaded = await adminGet("/v1/admin/billing/transactions");
  const rows = loaded.ok ? ((loaded.body as { transactions?: Row[] }).transactions ?? []) : [];
  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <div>
        <p className="sb-label">Billing</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Transactions</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <ul className="flex flex-col gap-2 text-sm">
        {rows.length === 0 ? <li className="text-text-muted">No transactions</li> : rows.map((row) => (
          <li key={row.id}>{row.kind} · {row.status} · {row.workspaceId ?? "unmatched"} · {row.amountUsd == null ? "—" : `$${row.amountUsd}`}</li>
        ))}
      </ul>
    </section>
  );
}
