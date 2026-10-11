import { adminGet } from "@/lib/admin-fetch";
import { saveFallback, saveWorkspaceCap } from "./actions";

export const dynamic = "force-dynamic";

type CostRow = { workspaceId: string; model: string; usd: number; cap: number | null; percent: number | null };

export default async function AiPage() {
  const month = new Date().toISOString().slice(0, 7);
  const loaded = await adminGet("/v1/admin/ai");
  const costs = await adminGet(`/v1/admin/ai/costs?month=${month}`);
  const body = loaded.ok ? (loaded.body as { provider?: string; killLlm?: boolean; geminiDisclosed?: boolean; guards?: string[]; fallback?: boolean }) : null;
  const rows = costs.ok ? ((costs.body as { rows?: CostRow[] }).rows ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="sb-label">AI</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Models</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <p className="text-sm text-text-muted">Effective provider {body?.provider ?? "—"} · Gemini {body?.geminiDisclosed ? "disclosed" : "not disclosed"} · kill {body?.killLlm ? "on" : "off"}</p>
      <p className="text-sm text-text-muted">Guards {(body?.guards ?? []).join(", ") || "—"}</p>
      <form action={saveFallback} className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" value="on" defaultChecked={body?.fallback !== false} />
        <span>Gemini fallback</span>
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Save</button>
      </form>
      <ul className="text-sm text-text-muted">
        {rows.length === 0 ? <li>No spend in {month}</li> : rows.map((row) => (
          <li key={`${row.workspaceId}-${row.model}`}>{row.workspaceId} · {row.model || "—"} · ${row.usd} / cap {row.cap ?? "none"} · {row.percent ?? "—"}%</li>
        ))}
      </ul>
      <form action={saveWorkspaceCap} className="flex gap-2 text-sm">
        <input name="workspaceId" placeholder="Workspace" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <input name="cap" placeholder="Cap USD" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Set cap</button>
      </form>
    </section>
  );
}
