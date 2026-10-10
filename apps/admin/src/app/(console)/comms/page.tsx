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
      <h2 className="text-sm font-medium">Banner</h2>
      <form action={postAnnouncement} className="flex flex-col gap-2 text-sm">
        <input name="body" placeholder="Banner" maxLength={280} className="rounded-md border px-2 py-1" required />
        <select name="locale" className="rounded-md border px-2 py-1" defaultValue="all">
          <option value="all">All</option>
          <option value="en">English</option>
          <option value="ar">Arabic</option>
        </select>
        <input name="startsAt" type="datetime-local" className="rounded-md border px-2 py-1" required />
        <input name="endsAt" type="datetime-local" className="rounded-md border px-2 py-1" required />
        <button type="submit" className="w-fit rounded-md border px-2 py-1">Post banner</button>
      </form>
      <h2 className="text-sm font-medium">Maintenance</h2>
      <form action={setMaintenance} className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" value="on" />
        <input name="message" placeholder="Message" className="rounded-md border px-2 py-1" />
        <button type="submit" className="rounded-md border px-2 py-1">Save</button>
      </form>
    </section>
  );
}
