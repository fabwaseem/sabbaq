import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const loaded = await adminGet("/v1/admin/ai/evals");
  const runs = loaded.ok ? ((loaded.body as { runs?: { id: string; failed: number; passed: number; total: number }[] }).runs ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="sb-label">AI</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Review</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <ul className="text-sm text-text-muted">
        {runs.length === 0 ? <li>No eval runs</li> : runs.map((run) => <li key={run.id}>{run.passed} passed · {run.failed} failed · {run.total}</li>)}
      </ul>
    </section>
  );
}
