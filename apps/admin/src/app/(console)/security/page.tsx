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
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Settings</p>
        <h1 className="text-2xl font-semibold tracking-tight">Security</h1>
      </div>
      <ul className="text-sm text-muted-foreground">{sessionRows.map((row) => <li key={row.sid}>{row.sid} · {row.ip ?? "—"}</li>)}</ul>
      <ul className="text-sm text-muted-foreground">{requestRows.map((row) => <li key={row.id}>{row.kind} · {row.status}</li>)}</ul>
      <form action={openRequest} className="flex gap-2 text-sm">
        <input name="workspaceId" placeholder="Workspace id" className="rounded-md border px-2 py-1" required />
        <select name="kind" className="rounded-md border px-2 py-1" defaultValue="export"><option value="export">Export</option><option value="delete">Delete</option></select>
        <button type="submit" className="rounded-md border px-2 py-1">Open request</button>
      </form>
      <form action={closeRequest} className="flex gap-2 text-sm">
        <input name="id" placeholder="Request id" className="rounded-md border px-2 py-1" required />
        <button type="submit" className="rounded-md border px-2 py-1">Close</button>
      </form>
      <ul className="text-sm text-muted-foreground">{missing.map((row) => <li key={row.id}>{row.slug} has not accepted the current DPA</li>)}</ul>
      <ul className="text-sm text-muted-foreground">{piiRows.map((row) => <li key={row.id}>{row.actorEmail} · {row.reason}</li>)}</ul>
      <form action={saveAllowlist} className="flex gap-2 text-sm">
        <input name="list" placeholder="IP allowlist" className="rounded-md border px-2 py-1" />
        <button type="submit" className="rounded-md border px-2 py-1">Save allowlist</button>
      </form>
      <form action={runRetention}><button type="submit" className="rounded-md border px-2 py-1 text-sm">Run retention</button></form>
    </section>
  );
}
