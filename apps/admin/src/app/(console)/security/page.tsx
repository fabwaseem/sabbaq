import { adminGet } from "@/lib/admin-fetch";
import { closeRequest, openRequest, runRetention, saveAllowlist } from "./actions";

export const dynamic = "force-dynamic";

type Session = { sid: string; ip?: string | null };
type RequestRow = { id: string; kind: string; status: string };
type Pii = { id: string; actorEmail: string; reason: string };
type Dpa = { id: string; slug: string };

export default async function SecurityPage() {
  const [sessions, requests, dpa, pii] = await Promise.all([
    adminGet("/v1/admin/security/sessions"),
    adminGet("/v1/admin/security/requests"),
    adminGet("/v1/admin/security/dpa"),
    adminGet("/v1/admin/security/pii"),
  ]);
  const sessionRows = sessions.ok ? ((sessions.body as { rows?: Session[] }).rows ?? []) : [];
  const requestRows = requests.ok ? ((requests.body as { rows?: RequestRow[] }).rows ?? []) : [];
  const missing = dpa.ok ? ((dpa.body as { missing?: Dpa[] }).missing ?? []) : [];
  const piiRows = pii.ok ? ((pii.body as { rows?: Pii[] }).rows ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="sb-label">Settings</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Security</p>
      </div>
      <ul className="text-sm text-text-muted">{sessionRows.map((row) => <li key={row.sid}>{row.sid} · {row.ip ?? "—"}</li>)}</ul>
      <ul className="text-sm text-text-muted">{requestRows.map((row) => <li key={row.id}>{row.kind} · {row.status}</li>)}</ul>
      <form action={openRequest} className="flex gap-2 text-sm">
        <input name="workspaceId" placeholder="Workspace id" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <select name="kind" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" defaultValue="export"><option value="export">Export</option><option value="delete">Delete</option></select>
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Open request</button>
      </form>
      <form action={closeRequest} className="flex gap-2 text-sm">
        <input name="id" placeholder="Request id" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Close</button>
      </form>
      <ul className="text-sm text-text-muted">{missing.map((row) => <li key={row.id}>{row.slug} has not accepted the current DPA</li>)}</ul>
      <ul className="text-sm text-text-muted">{piiRows.map((row) => <li key={row.id}>{row.actorEmail} · {row.reason}</li>)}</ul>
      <form action={saveAllowlist} className="flex gap-2 text-sm">
        <input name="list" placeholder="IP allowlist" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Save allowlist</button>
      </form>
      <form action={runRetention}><button type="submit" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden text-sm">Run retention</button></form>
    </section>
  );
}
