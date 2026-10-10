import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; name: string; language: string; status: string; error: string | null; workspaceId: string };

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const workspaceId = typeof params.workspaceId === "string" ? params.workspaceId : "";
  const loaded = await adminGet(`/v1/admin/whatsapp/templates?workspaceId=${encodeURIComponent(workspaceId)}`);
  const rows = loaded.ok ? ((loaded.body as { templates?: Row[] }).templates ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">WhatsApp</p>
        <h1 className="text-2xl font-semibold tracking-tight">Templates</h1>
      </div>
      <form method="get" className="flex gap-2">
        <input name="workspaceId" defaultValue={workspaceId} placeholder="One workspace id" aria-label="Workspace" className="h-9 rounded-md border border-input bg-card px-3" />
        <button className="h-9 rounded-md bg-primary px-3 text-sm text-primary-foreground">Filter</button>
      </form>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2 text-start">Name</th>
              <th className="px-3 py-2 text-start">Language</th>
              <th className="px-3 py-2 text-start">Status</th>
              <th className="px-3 py-2 text-start">Error</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">No templates</td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <td className="px-3 py-2">{row.name}</td>
                <td className="px-3 py-2">{row.language}</td>
                <td className="px-3 py-2">{row.status}</td>
                <td className="px-3 py-2">{row.error ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
