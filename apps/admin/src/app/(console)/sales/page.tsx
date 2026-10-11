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
        <p className="sb-label">Sales</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Demo desk</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <ul className="flex flex-col gap-3 text-sm">
        {items.length === 0 ? <li className="text-text-muted">No requests</li> : items.map((item) => (
          <li key={item.id} className="flex flex-col gap-1">
            <span>{item.name} · {item.brokerage} · {item.whatsapp} · {item.status}</span>
            <span className="text-text-muted">{item.utm ? Object.keys(item.utm).join(", ") : "No UTM"}</span>
            <form action={updateDemo} className="flex gap-2">
              <input type="hidden" name="id" value={item.id} />
              <input name="status" defaultValue={item.status} className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
              <input name="notes" placeholder="Notes" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
              <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Save</button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
