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
        <p className="sb-label">User</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">{user?.email || id}</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <p className="text-sm text-text-muted">{user?.role} · {user?.disabledAt ? "disabled" : "active"}</p>
      <ul className="text-sm">
        {(user?.memberships ?? []).map((membership) => (
          <li key={membership.id} className="flex flex-wrap items-center gap-2">
            <span>{membership.workspaceName ?? membership.id} · {membership.role}{membership.roleMismatch ? " · role mismatch" : ""}</span>
            <form action={userAction} className="flex gap-2">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="action" value="role" />
              <input type="hidden" name="membershipId" value={membership.id} />
              <input name="role" defaultValue={membership.role} aria-label="Role" className="h-[38px] w-24 rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
              <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Change role</button>
            </form>
          </li>
        ))}
      </ul>
      <form action={userAction} className="flex flex-wrap gap-2">
        <input type="hidden" name="id" value={id} />
        <button name="action" value="verify" className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Verify</button>
        <button name="action" value="reset" className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Send reset</button>
        <button name="action" value="revoke" className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Revoke sessions</button>
        <button name="action" value="disable" className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Disable</button>
        <button name="action" value="enable" className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Enable</button>
      </form>
      <section>
        <h2 className="text-sm font-medium">Logins</h2>
        <ul className="text-sm text-text-muted">
          {attempts.length === 0 ? <li>No logins</li> : attempts.map((row) => <li key={row.id}>{row.success ? "success" : "failed"} · {row.createdAt}</li>)}
        </ul>
      </section>
    </section>
  );
}
