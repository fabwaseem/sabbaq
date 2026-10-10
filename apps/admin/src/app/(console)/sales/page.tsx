import { adminGet } from "@/lib/admin-fetch";
import { updateDemo } from "./actions";

export const dynamic = "force-dynamic";

type Item = { id: string; name: string; brokerage: string; whatsapp: string; status: string; utm: Record<string, string> | null };

export default async function SalesPage() {
  const loaded = await adminGet("/v1/admin/demo-requests/index");
  const items = loaded.ok ? ((loaded.body as { items?: Item[] }).items ?? []) : [];
  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Sales</p>
        <h1 className="text-2xl font-semibold tracking-tight">Demo desk</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="flex flex-col gap-3 text-sm">
        {items.length === 0 ? <li className="text-muted-foreground">No requests</li> : items.map((item) => (
          <li key={item.id} className="flex flex-col gap-1">
            <span>{item.name} · {item.brokerage} · {item.whatsapp} · {item.status}</span>
            <span className="text-muted-foreground">{item.utm ? Object.keys(item.utm).join(", ") : "No UTM"}</span>
            <form action={updateDemo} className="flex gap-2">
              <input type="hidden" name="id" value={item.id} />
              <input name="status" defaultValue={item.status} className="rounded-md border px-2 py-1" />
              <input name="notes" placeholder="Notes" className="rounded-md border px-2 py-1" />
              <button type="submit" className="rounded-md border px-2 py-1">Save</button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
