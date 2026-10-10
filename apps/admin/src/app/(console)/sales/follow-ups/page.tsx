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
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Sales</p>
        <h1 className="text-2xl font-semibold tracking-tight">Follow-ups</h1>
      </div>
      <p className="text-sm text-muted-foreground">{spots ?? "—"} founding spots left</p>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="text-sm text-muted-foreground">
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
              <button type="submit" className="rounded-md border px-2 py-1">Done</button>
            </form>
          </li>
        ))}
      </ul>
      <form action={addTask} className="flex gap-2 text-sm">
        <input name="note" placeholder="Note" className="rounded-md border px-2 py-1" />
        <input name="dueOn" type="date" className="rounded-md border px-2 py-1" required />
        <button type="submit" className="rounded-md border px-2 py-1">Add</button>
      </form>
    </section>
  );
}
