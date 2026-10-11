import { adminGet } from "@/lib/admin-fetch";
import { postAnnouncement, setMaintenance } from "./actions";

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
        <p className="sb-label">Sales</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Mail</p>
      </div>
      <ul className="text-sm text-text-muted">
        {rows.length === 0 ? <li>No mail logged</li> : rows.map((row) => <li key={row.id}>{row.kind} · {row.workspaceId}</li>)}
      </ul>
      <h2 className="text-sm font-medium">trial_3d</h2>
      <p className="text-sm">{english?.subject}</p>
      <pre className="whitespace-pre-wrap text-sm text-text-muted">{english?.text}</pre>
      <p className="text-sm">{arabic?.subject}</p>
      <pre className="whitespace-pre-wrap text-sm text-text-muted">{arabic?.text}</pre>
      <h2 className="text-sm font-medium">Banner</h2>
      <form action={postAnnouncement} className="flex flex-col gap-2 text-sm">
        <input name="body" placeholder="Banner" maxLength={280} className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <select name="locale" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" defaultValue="all">
          <option value="all">All</option>
          <option value="en">English</option>
          <option value="ar">Arabic</option>
        </select>
        <input name="startsAt" type="datetime-local" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <input name="endsAt" type="datetime-local" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" required />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Post banner</button>
      </form>
      <h2 className="text-sm font-medium">Maintenance</h2>
      <form action={setMaintenance} className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" value="on" />
        <input name="message" placeholder="Message" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Save</button>
      </form>
    </section>
  );
}
