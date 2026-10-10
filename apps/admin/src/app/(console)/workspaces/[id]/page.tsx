import { adminGet } from "@/lib/admin-fetch";
import { workspaceAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function WorkspaceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = await adminGet(`/v1/admin/workspaces/${encodeURIComponent(id)}`);
  const body = loaded.ok ? (loaded.body as {
    profile?: { name?: string; slug?: string; timezone?: string };
    plan?: { plan?: string | null; billingStatus?: string | null };
    onboarding?: { step?: string | null; completed?: string[] };
    usage?: { leads?: number };
    connections?: { phoneNumberId: string; displayNumber?: string | null; tokenHealth?: string }[];
    templates?: { name: string; status: string }[];
    agents?: { name: string; phone?: string | null }[];
    members?: { email: string; role: string }[];
    flags?: { shadowMode?: boolean; shadowForced?: boolean };
    listingFeedStatus?: string | null;
    listingFeedError?: string | null;
    knowledge?: { title: string; status: string; error?: string | null }[];
    persona?: { tone?: string | null };
    consent?: { granted?: number; withdrawn?: number };
    costsUsd?: number;
    weekId?: string | null;
    audit?: { action: string }[];
  }) : null;
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Workspace</p>
        <h1 className="text-2xl font-semibold tracking-tight">{body?.profile?.name || id}</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <section>
        <h2 className="text-sm font-medium">Profile</h2>
        <p className="text-sm text-muted-foreground">{body?.profile?.slug} · {body?.profile?.timezone}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Plan</h2>
        <p className="text-sm text-muted-foreground">{body?.plan?.plan ?? "—"} · {body?.plan?.billingStatus ?? "—"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Usage</h2>
        <p className="text-sm text-muted-foreground">{body?.usage?.leads ?? 0} leads</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Onboarding</h2>
        <p className="text-sm text-muted-foreground">{body?.onboarding?.step ?? "—"} · {(body?.onboarding?.completed ?? []).join(", ") || "none"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">WhatsApp</h2>
        <ul className="text-sm text-muted-foreground">
          {(body?.connections ?? []).map((row) => (
            <li key={row.phoneNumberId}>{row.displayNumber ?? row.phoneNumberId} · {row.tokenHealth}</li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-sm font-medium">Templates</h2>
        <p className="text-sm text-muted-foreground">{(body?.templates ?? []).map((row) => `${row.name} (${row.status})`).join(", ") || "none"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Agents</h2>
        <p className="text-sm text-muted-foreground">{(body?.agents ?? []).map((row) => `${row.name} ${row.phone ?? ""}`).join(", ") || "none"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">People</h2>
        <p className="text-sm text-muted-foreground">{(body?.members ?? []).map((row) => `${row.email} ${row.role}`).join(", ") || "none"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Listings</h2>
        <p className="text-sm text-muted-foreground">{body?.listingFeedStatus ?? "—"} · {body?.listingFeedError ?? "—"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Knowledge</h2>
        <p className="text-sm text-muted-foreground">{(body?.knowledge ?? []).map((row) => `${row.title} ${row.status}${row.error ? ` ${row.error}` : ""}`).join(", ") || "none"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Persona</h2>
        <p className="text-sm text-muted-foreground">{body?.persona?.tone ?? "—"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Flags</h2>
        <p className="text-sm text-muted-foreground">shadow {body?.flags?.shadowMode ? "on" : "off"} · forced {body?.flags?.shadowForced ? "on" : "off"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Consent</h2>
        <p className="text-sm text-muted-foreground">{body?.consent?.granted ?? 0} granted · {body?.consent?.withdrawn ?? 0} withdrawn</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Costs</h2>
        <p className="text-sm text-muted-foreground">{body?.costsUsd ?? 0} USD · week {body?.weekId ?? "—"}</p>
      </section>
      <section>
        <h2 className="text-sm font-medium">Audit</h2>
        <p className="text-sm text-muted-foreground">{(body?.audit ?? []).map((row) => row.action).join(", ") || "none"}</p>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">Actions</h2>
        <p className="text-sm text-muted-foreground">Changing the plan does not update the Paddle price.</p>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <button name="action" value="suspend" className="h-9 rounded-md border border-border px-3 text-sm">Suspend</button>
          <button name="action" value="resume" className="h-9 rounded-md border border-border px-3 text-sm">Resume</button>
          <button name="action" value="onboarding/reset" className="h-9 rounded-md border border-border px-3 text-sm">Reset WhatsApp step</button>
          <input type="hidden" name="step" value="whatsapp" />
          <button name="action" value="templates/sync" className="h-9 rounded-md border border-border px-3 text-sm">Sync templates</button>
          <button name="action" value="token-reminder/reset" className="h-9 rounded-md border border-border px-3 text-sm">Reset token reminder</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="trial" />
          <input name="days" type="number" min={1} max={30} defaultValue={7} aria-label="Trial days" className="h-9 w-20 rounded-md border border-input bg-card px-3" />
          <button className="h-9 rounded-md border border-border px-3 text-sm">Extend trial</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="plan" />
          <input name="plan" defaultValue="growth" aria-label="Plan" className="h-9 w-28 rounded-md border border-input bg-card px-3" />
          <button className="h-9 rounded-md border border-border px-3 text-sm">Change plan</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="credits" />
          <input name="amountUsd" type="number" defaultValue={25} aria-label="Credit USD" className="h-9 w-24 rounded-md border border-input bg-card px-3" />
          <input name="reason" placeholder="Reason" aria-label="Credit reason" className="h-9 rounded-md border border-input bg-card px-3" />
          <button className="h-9 rounded-md border border-border px-3 text-sm">Add credit</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="notes" />
          <input name="body" placeholder="Note" aria-label="Note" className="h-9 min-w-48 rounded-md border border-input bg-card px-3" />
          <button className="h-9 rounded-md border border-border px-3 text-sm">Save note</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="tags" />
          <input name="tag" placeholder="Tag" aria-label="Tag" className="h-9 rounded-md border border-input bg-card px-3" />
          <button className="h-9 rounded-md border border-border px-3 text-sm">Add tag</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="export" />
          <button className="h-9 rounded-md border border-border px-3 text-sm">Export</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="delete" />
          <input name="confirmSlug" placeholder="Type the slug" aria-label="Confirm slug" className="h-9 rounded-md border border-input bg-card px-3" />
          <button className="h-9 rounded-md border border-border px-3 text-sm">Delete</button>
        </form>
        <form action={workspaceAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="delete/cancel" />
          <button className="h-9 rounded-md border border-border px-3 text-sm">Restore</button>
        </form>
      </section>
    </section>
  );
}
