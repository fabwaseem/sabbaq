import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; workspaceId: string; kind: string; createdAt: string };

export default async function CommsPage() {
  const log = await adminGet("/v1/admin/mail");
  const en = await adminGet("/v1/admin/mail/preview?kind=trial_3d&locale=en");
  const ar = await adminGet("/v1/admin/mail/preview?kind=trial_3d&locale=ar");
  const rows = log.ok ? ((log.body as { mail?: Row[] }).mail ?? []) : [];
  const english = en.ok ? (en.body as { subject?: string; text?: string }) : null;
  const arabic = ar.ok ? (ar.body as { subject?: string; text?: string }) : null;
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Sales</p>
        <h1 className="text-2xl font-semibold tracking-tight">Mail</h1>
      </div>
      <ul className="text-sm text-muted-foreground">
        {rows.length === 0 ? <li>No mail logged</li> : rows.map((row) => <li key={row.id}>{row.kind} · {row.workspaceId}</li>)}
      </ul>
      <h2 className="text-sm font-medium">trial_3d</h2>
      <p className="text-sm">{english?.subject}</p>
      <pre className="whitespace-pre-wrap text-sm text-muted-foreground">{english?.text}</pre>
      <p className="text-sm">{arabic?.subject}</p>
      <pre className="whitespace-pre-wrap text-sm text-muted-foreground">{arabic?.text}</pre>
    </section>
  );
}
