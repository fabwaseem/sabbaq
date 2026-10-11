import { adminGet } from "@/lib/admin-fetch";
import { addTask, completeTask } from "./actions";

export const dynamic = "force-dynamic";

type Trial = { id: string; brandName: string | null; slug: string; trialEndsAt: string };
type Task = { id: string; note: string; dueOn: string };

export default async function FollowUpsPage() {
  const loaded = await adminGet("/v1/admin/sales/follow-ups");
  const founding = await adminGet("/v1/admin/billing/founding");
  const body = loaded.ok ? (loaded.body as { trials?: Trial[]; tasks?: Task[] }) : null;
  const spots = founding.ok ? (founding.body as { spotsLeft?: number }).spotsLeft : null;
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="sb-label">Sales</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Follow-ups</p>
      </div>
      <p className="text-sm text-text-muted">{spots ?? "—"} founding spots left</p>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <ul className="text-sm text-text-muted">
        {(body?.trials ?? []).length === 0 ? <li>No trials ending this week</li> : (body?.trials ?? []).map((trial) => (
          <li key={trial.id}>{trial.brandName || trial.slug} · {trial.trialEndsAt}</li>
        ))}
      </ul>
      <ul className="flex flex-col gap-2 text-sm">
        {(body?.tasks ?? []).map((task) => (
          <li key={task.id} className="flex items-center justify-between gap-3">
            <span>{task.note || "Task"} · {task.dueOn}</span>
            <form action={completeTask}>
              <input type="hidden" name="id" value={task.id} />
              <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Done</button>
            </form>
          </li>
        ))}
      </ul>
      <form action={addTask} className="flex gap-2 text-sm">
        <input name="note" placeholder="Note" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <input name="dueOn" type="date" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Add</button>
      </form>
    </section>
  );
}
