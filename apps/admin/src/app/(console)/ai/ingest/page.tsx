import { adminGet } from "@/lib/admin-fetch";
import { reprocessSource } from "../actions";

export const dynamic = "force-dynamic";

type Source = { id: string; workspaceId: string; kind: string; status: string; title: string | null; error: string | null };

export default async function IngestPage() {
  const loaded = await adminGet("/v1/admin/ai/ingest");
  const sources = loaded.ok ? ((loaded.body as { sources?: Source[] }).sources ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="sb-label">AI</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Ingest</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <ul className="flex flex-col gap-2 text-sm">
        {sources.length === 0 ? <li className="text-text-muted">Nothing queued</li> : sources.map((source) => (
          <li key={source.id} className="flex items-center justify-between gap-3">
            <span>{source.title || source.kind} · {source.status}{source.error ? ` · ${source.error}` : ""}</span>
            <form action={reprocessSource}>
              <input type="hidden" name="id" value={source.id} />
              <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Reprocess</button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
