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
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">WhatsApp</p>
        <h1 className="text-2xl font-semibold tracking-tight">Webhooks</h1>
        <p className="text-sm text-muted-foreground">Replaying a Paddle row applies that event again.</p>
      </div>
      <form method="get" className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Dedupe or error" aria-label="Search" className="h-9 rounded-md border border-input bg-card px-3" />
        <input name="provider" defaultValue={provider} placeholder="whatsapp or paddle" aria-label="Provider" className="h-9 rounded-md border border-input bg-card px-3" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="includeDone" value="1" defaultChecked={includeDone} /> Include done</label>
        <button className="h-9 rounded-md bg-primary px-3 text-sm text-primary-foreground">Filter</button>
      </form>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2 text-start">Source</th>
              <th className="px-3 py-2 text-start">Status</th>
              <th className="px-3 py-2 text-start">Error</th>
              <th className="px-3 py-2 text-start"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">No unresolved events</td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <td className="px-3 py-2">{row.label}</td>
                <td className="px-3 py-2">{row.status} · {row.attempts}</td>
                <td className="px-3 py-2">{row.lastError ?? "—"}</td>
                <td className="px-3 py-2">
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
