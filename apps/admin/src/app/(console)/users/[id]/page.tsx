import { adminGet } from "@/lib/admin-fetch";
import { userAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = await adminGet(`/v1/admin/users/${encodeURIComponent(id)}`);
  const logins = await adminGet(`/v1/admin/users/${encodeURIComponent(id)}/logins`);
  const user = loaded.ok ? (loaded.body as { user?: { email?: string; role?: string; disabledAt?: string | null; memberships?: { id: string; workspaceName?: string | null; role: string; roleMismatch?: boolean }[] } }).user : null;
  const attempts = logins.ok ? ((logins.body as { logins?: { id: string; success: boolean; createdAt: string }[] }).logins ?? []) : [];
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">User</p>
        <h1 className="text-2xl font-semibold tracking-tight">{user?.email || id}</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <p className="text-sm text-muted-foreground">{user?.role} · {user?.disabledAt ? "disabled" : "active"}</p>
      <ul className="text-sm">
        {(user?.memberships ?? []).map((membership) => (
          <li key={membership.id} className="flex flex-wrap items-center gap-2">
            <span>{membership.workspaceName ?? membership.id} · {membership.role}{membership.roleMismatch ? " · role mismatch" : ""}</span>
            <form action={userAction} className="flex gap-2">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="action" value="role" />
              <input type="hidden" name="membershipId" value={membership.id} />
              <input name="role" defaultValue={membership.role} aria-label="Role" className="h-9 w-24 rounded-md border border-input bg-card px-3" />
              <button className="h-9 rounded-md border border-border px-3 text-sm">Change role</button>
            </form>
          </li>
        ))}
      </ul>
      <form action={userAction} className="flex flex-wrap gap-2">
        <input type="hidden" name="id" value={id} />
        <button name="action" value="verify" className="h-9 rounded-md border border-border px-3 text-sm">Verify</button>
        <button name="action" value="reset" className="h-9 rounded-md border border-border px-3 text-sm">Send reset</button>
        <button name="action" value="revoke" className="h-9 rounded-md border border-border px-3 text-sm">Revoke sessions</button>
        <button name="action" value="disable" className="h-9 rounded-md border border-border px-3 text-sm">Disable</button>
        <button name="action" value="enable" className="h-9 rounded-md border border-border px-3 text-sm">Enable</button>
      </form>
      <section>
        <h2 className="text-sm font-medium">Logins</h2>
        <ul className="text-sm text-muted-foreground">
          {attempts.length === 0 ? <li>No logins</li> : attempts.map((row) => <li key={row.id}>{row.success ? "success" : "failed"} · {row.createdAt}</li>)}
        </ul>
      </section>
    </section>
  );
}
