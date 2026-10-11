import { adminGet } from "@/lib/admin-fetch";
import { parseTableQuery, type TableQuery } from "@/lib/table-query";
import { AuditTable, type AuditRow } from "./audit-table";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

export default async function AuditPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const parsed = parseTableQuery(params);
  const query: TableQuery = parsed.ok ? parsed.value : { page: 1, pageSize: 25, sort: null, dir: "desc", q: "", filters: {} };
  const action = one(params.action);
  const actor = one(params.actor);
  const workspaceId = one(params.workspaceId);
  const search = new URLSearchParams();
  if (action) search.set("action", action);
  if (actor) search.set("actor", actor);
  if (workspaceId) search.set("workspaceId", workspaceId);
  search.set("page", String(query.page));
  search.set("pageSize", String(query.pageSize));
  const loaded = await adminGet(`/v1/admin/audit?${search.toString()}`);
  const body = loaded.ok ? (loaded.body as { rows?: Array<Record<string, unknown>>; total?: number }) : null;
  const rows: AuditRow[] = (body?.rows ?? []).map((row) => ({
    id: String(row.id ?? ""),
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
    actorEmail: String(row.actorEmail ?? ""),
    action: String(row.action ?? ""),
    workspaceId: String(row.workspaceId ?? ""),
    targetId: String(row.targetId ?? ""),
  }));

  return (
    <section className="flex flex-col gap-4">
      <div>
        <p className="sb-label">Audit</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Events</p>
      </div>
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          Action
          <input name="action" defaultValue={action} className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Actor
          <input name="actor" defaultValue={actor} className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Workspace
          <input name="workspaceId" defaultValue={workspaceId} className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        </label>
        <button type="submit" className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-accent px-3.5 text-sm font-medium text-accent-fg">
          Filter
        </button>
      </form>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <AuditTable rows={rows} query={query} total={body?.total ?? 0} />
    </section>
  );
}

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}
