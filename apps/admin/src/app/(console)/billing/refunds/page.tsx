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
        <p className="sb-label">Billing</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Guarantee refunds</p>
      </div>
      <p className="text-sm text-text-muted">Refund in Paddle first, then record the adjustment id. One guarantee refund per workspace, for the first paid month only.</p>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <form action={recordRefund} className="flex flex-col gap-2 text-sm">
        <input name="workspaceId" placeholder="Workspace" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <input name="month" type="month" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <input name="medianMs" placeholder="Median ms, or empty" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <input name="adjustmentId" placeholder="adj_…" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Record adjustment</button>
      </form>
      <ul className="text-sm text-text-muted">
        {refunds.length === 0 ? <li>None recorded</li> : refunds.map((row, index) => (
          <li key={`${row.adjustmentId ?? index}`}>{row.workspaceId ?? "—"} · {row.month ?? "—"} · {row.adjustmentId ?? "—"}</li>
        ))}
      </ul>
    </section>
  );
}
