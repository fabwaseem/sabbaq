import { adminGet } from "@/lib/admin-fetch";
import { replayWebhook } from "./actions";

export const dynamic = "force-dynamic";

type Row = { id: string; label: string; provider: string; status: string; attempts: number; lastError: string | null; workspaceId: string | null };

export default async function WebhooksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const provider = typeof params.provider === "string" ? params.provider : "";
  const q = typeof params.q === "string" ? params.q : "";
  const includeDone = params.includeDone === "1";
  const search = new URLSearchParams();
  if (provider) search.set("provider", provider);
  if (q) search.set("q", q);
  if (includeDone) search.set("includeDone", "1");
  const loaded = await adminGet(`/v1/admin/webhooks?${search.toString()}`);
  const rows = loaded.ok ? ((loaded.body as { events?: Row[] }).events ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <div>
        <p className="sb-label">WhatsApp</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Webhooks</p>
        <p className="text-sm text-text-muted">Replaying a Paddle row applies that event again.</p>
      </div>
      <form method="get" className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Dedupe or error" aria-label="Search" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <input name="provider" defaultValue={provider} placeholder="whatsapp or paddle" aria-label="Provider" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="includeDone" value="1" defaultChecked={includeDone} /> Include done</label>
        <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-accent px-3.5 text-sm font-medium text-accent-fg">Filter</button>
      </form>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <div className="max-h-[min(720px,calc(100vh-220px))] overflow-auto rounded-lg border border-border bg-surface shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-text-muted">
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Source</th>
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Status</th>
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Error</th>
              <th className="sticky top-0 z-10 border-b border-border bg-surface px-3 py-2 text-start text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-10 text-center text-sm text-text-muted">No unresolved events</td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <td className="border-b border-border px-3 py-2 align-middle">{row.label}</td>
                <td className="border-b border-border px-3 py-2 align-middle">{row.status} · {row.attempts}</td>
                <td className="border-b border-border px-3 py-2 align-middle">{row.lastError ?? "—"}</td>
                <td className="border-b border-border px-3 py-2 align-middle">
                  <form action={replayWebhook}>
                    <input type="hidden" name="id" value={row.id} />
                    <button className="h-8 rounded-md border border-border px-2 text-xs">{row.provider === "paddle" ? "Replay Paddle event" : "Retry"}</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
