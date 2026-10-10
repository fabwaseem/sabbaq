import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Due = { id: string; brandName: string | null; slug: string; days: number; shadowForced: boolean };
type Spot = { id: string; number: number; claimedAt: string; workspace: { brandName: string | null; slug: string; priceLockedUntil: string | null } };

export default async function FoundingPage() {
  const dunning = await adminGet("/v1/admin/billing/dunning");
  const founding = await adminGet("/v1/admin/billing/founding");
  const due = dunning.ok ? ((dunning.body as { workspaces?: Due[] }).workspaces ?? []) : [];
  const body = founding.ok ? (founding.body as { spotsLeft?: number; spots?: Spot[] }) : null;
  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Billing</p>
        <h1 className="text-2xl font-semibold tracking-tight">Founding</h1>
      </div>
      <p className="text-sm text-muted-foreground">{body?.spotsLeft ?? "—"} spots left</p>
      <h2 className="text-sm font-medium">Past due</h2>
      <ul className="text-sm text-muted-foreground">
        {due.length === 0 ? <li>None</li> : due.map((row) => (
          <li key={row.id}>{row.brandName || row.slug} · day {row.days} · {row.shadowForced ? "shadow forced" : "shadow not forced"}</li>
        ))}
      </ul>
      <h2 className="text-sm font-medium">Spots</h2>
      <ul className="text-sm text-muted-foreground">
        {(body?.spots ?? []).length === 0 ? <li>None claimed</li> : (body?.spots ?? []).map((spot) => (
          <li key={spot.id}>#{spot.number} · {spot.workspace.brandName || spot.workspace.slug} · lock {spot.workspace.priceLockedUntil ?? "—"}</li>
        ))}
      </ul>
    </section>
  );
}
