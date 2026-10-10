import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = await adminGet(`/v1/admin/users/${encodeURIComponent(id)}`);
  const user = loaded.ok ? (loaded.body as { user?: { email?: string; role?: string; disabledAt?: string | null; memberships?: { id: string; workspaceName?: string | null; role: string; roleMismatch?: boolean }[] } }).user : null;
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
          <li key={membership.id}>{membership.workspaceName ?? membership.id} · {membership.role}{membership.roleMismatch ? " · role mismatch" : ""}</li>
        ))}
      </ul>
    </section>
  );
}
