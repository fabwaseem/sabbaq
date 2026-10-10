import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const loaded = await adminGet("/v1/admin/ai/evals");
  const runs = loaded.ok ? ((loaded.body as { runs?: { id: string; failed: number; passed: number; total: number }[] }).runs ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">AI</p>
        <h1 className="text-2xl font-semibold tracking-tight">Review</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="text-sm text-muted-foreground">
        {runs.length === 0 ? <li>No eval runs</li> : runs.map((run) => <li key={run.id}>{run.passed} passed · {run.failed} failed · {run.total}</li>)}
      </ul>
    </section>
  );
}
