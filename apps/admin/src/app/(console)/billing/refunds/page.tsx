import { adminGet } from "@/lib/admin-fetch";
import { recordRefund } from "./actions";

export const dynamic = "force-dynamic";

type Refund = { workspaceId?: string; adjustmentId?: string; month?: string | null };

export default async function RefundsPage() {
  const loaded = await adminGet("/v1/admin/billing/refunds");
  const refunds = loaded.ok ? ((loaded.body as { refunds?: Refund[] }).refunds ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Billing</p>
        <h1 className="text-2xl font-semibold tracking-tight">Guarantee refunds</h1>
      </div>
      <p className="text-sm text-muted-foreground">Refund in Paddle first, then record the adjustment id. One guarantee refund per workspace, for the first paid month only.</p>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <form action={recordRefund} className="flex flex-col gap-2 text-sm">
        <input name="workspaceId" placeholder="Workspace" className="rounded-md border px-2 py-1" required />
        <input name="month" type="month" className="rounded-md border px-2 py-1" required />
        <input name="medianMs" placeholder="Median ms, or empty" className="rounded-md border px-2 py-1" />
        <input name="adjustmentId" placeholder="adj_…" className="rounded-md border px-2 py-1" required />
        <button type="submit" className="w-fit rounded-md border px-2 py-1">Record adjustment</button>
      </form>
      <ul className="text-sm text-muted-foreground">
        {refunds.length === 0 ? <li>None recorded</li> : refunds.map((row, index) => (
          <li key={`${row.adjustmentId ?? index}`}>{row.workspaceId ?? "—"} · {row.month ?? "—"} · {row.adjustmentId ?? "—"}</li>
        ))}
      </ul>
    </section>
  );
}
