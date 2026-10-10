import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; workspaceId: string | null; kind: string; status: string; amountUsd: number | null };

export default async function TransactionsPage() {
  const loaded = await adminGet("/v1/admin/billing/transactions");
  const rows = loaded.ok ? ((loaded.body as { transactions?: Row[] }).transactions ?? []) : [];
  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Billing</p>
        <h1 className="text-2xl font-semibold tracking-tight">Transactions</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="flex flex-col gap-2 text-sm">
        {rows.length === 0 ? <li className="text-muted-foreground">No transactions</li> : rows.map((row) => (
          <li key={row.id}>{row.kind} · {row.status} · {row.workspaceId ?? "unmatched"} · {row.amountUsd == null ? "—" : `$${row.amountUsd}`}</li>
        ))}
      </ul>
    </section>
  );
}
