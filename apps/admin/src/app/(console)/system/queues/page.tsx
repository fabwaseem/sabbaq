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
        <p className="sb-label">System</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Queues</p>
      </div>
      <p className="text-sm text-text-muted">Scheduler {body?.scheduler ? "on" : "off"} · last tick {body?.beatAt ?? "—"}</p>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <ul className="text-sm text-text-muted">
        {(body?.backups ?? []).length === 0 ? <li>No attestations</li> : (body?.backups ?? []).map((row) => (
          <li key={row.id}>{row.kind}{row.stale ? " · older than 90 days" : ""}</li>
        ))}
      </ul>
      <form action={attestBackup} className="flex gap-2 text-sm">
        <select name="kind" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" defaultValue="backup">
          <option value="backup">Backup</option>
          <option value="restore_test">Restore test</option>
        </select>
        <input name="note" placeholder="Note" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Record</button>
      </form>
      <form action={retryJob} className="flex gap-2 text-sm">
        <input name="id" placeholder="Job id" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Retry</button>
      </form>
      <ul className="text-sm text-text-muted">
        {keys.map((row) => <li key={`${row.prefix}:${row.suffix}`}>{row.prefix} · {row.suffix} · {row.count}</li>)}
      </ul>
    </section>
  );
}
