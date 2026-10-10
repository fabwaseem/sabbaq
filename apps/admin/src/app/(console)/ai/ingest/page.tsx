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
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">AI</p>
        <h1 className="text-2xl font-semibold tracking-tight">Ingest</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="flex flex-col gap-2 text-sm">
        {sources.length === 0 ? <li className="text-muted-foreground">Nothing queued</li> : sources.map((source) => (
          <li key={source.id} className="flex items-center justify-between gap-3">
            <span>{source.title || source.kind} · {source.status}{source.error ? ` · ${source.error}` : ""}</span>
            <form action={reprocessSource}>
              <input type="hidden" name="id" value={source.id} />
              <button type="submit" className="rounded-md border px-2 py-1">Reprocess</button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
