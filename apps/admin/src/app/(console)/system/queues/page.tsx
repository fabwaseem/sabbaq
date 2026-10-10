import { adminGet } from "@/lib/admin-fetch";
import { attestBackup, retryJob } from "./actions";

export const dynamic = "force-dynamic";

type Key = { prefix: string; suffix: string; count: number };
type Backup = { id: string; kind: string; stale?: boolean };

export default async function QueuesPage() {
  const loaded = await adminGet("/v1/admin/system/queues");
  const limits = await adminGet("/v1/admin/system/limits");
  const body = loaded.ok ? (loaded.body as { scheduler?: boolean; beatAt?: string | null; backups?: Backup[] }) : null;
  const keys = limits.ok ? ((limits.body as { keys?: Key[] }).keys ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">System</p>
        <h1 className="text-2xl font-semibold tracking-tight">Queues</h1>
      </div>
      <p className="text-sm text-muted-foreground">Scheduler {body?.scheduler ? "on" : "off"} · last tick {body?.beatAt ?? "—"}</p>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="text-sm text-muted-foreground">
        {(body?.backups ?? []).length === 0 ? <li>No attestations</li> : (body?.backups ?? []).map((row) => (
          <li key={row.id}>{row.kind}{row.stale ? " · older than 90 days" : ""}</li>
        ))}
      </ul>
      <form action={attestBackup} className="flex gap-2 text-sm">
        <select name="kind" className="rounded-md border px-2 py-1" defaultValue="backup">
          <option value="backup">Backup</option>
          <option value="restore_test">Restore test</option>
        </select>
        <input name="note" placeholder="Note" className="rounded-md border px-2 py-1" />
        <button type="submit" className="rounded-md border px-2 py-1">Record</button>
      </form>
      <form action={retryJob} className="flex gap-2 text-sm">
        <input name="id" placeholder="Job id" className="rounded-md border px-2 py-1" required />
        <button type="submit" className="rounded-md border px-2 py-1">Retry</button>
      </form>
      <ul className="text-sm text-muted-foreground">
        {keys.map((row) => <li key={`${row.prefix}:${row.suffix}`}>{row.prefix} · {row.suffix} · {row.count}</li>)}
      </ul>
    </section>
  );
}
