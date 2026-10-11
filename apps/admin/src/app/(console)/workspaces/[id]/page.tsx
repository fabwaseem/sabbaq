import { adminGet } from "@/lib/admin-fetch";
import { workspaceAction } from "./actions";
import { connectWhatsappManual, submitWhatsappTemplates } from "./whatsapp-action";

export const dynamic = "force-dynamic";

export default async function WorkspaceDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const { id } = await params;
  const notice = (await searchParams).notice?.trim() ?? "";
  const loaded = await adminGet(`/v1/admin/workspaces/${encodeURIComponent(id)}`);
  const body = loaded.ok ? (loaded.body as {
    profile?: { name?: string; slug?: string; timezone?: string };
    plan?: { plan?: string | null; billingStatus?: string | null; paidUntil?: string | null };
    onboarding?: { step?: string | null; completed?: string[] };
    usage?: { leads?: number; conversations?: number; cap?: number | null; trialCap?: boolean };
    connections?: { phoneNumberId: string; displayNumber?: string | null; tokenHealth?: string }[];
    templates?: { name: string; language?: string; status: string; error?: string | null }[];
    agents?: { name: string; phone?: string | null }[];
    members?: { email: string; role: string }[];
    flags?: { shadowMode?: boolean; shadowForced?: boolean; founding?: boolean; liveSince?: string | null };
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
    <section className="flex flex-col gap-4">
      <div>
        <p className="sb-label">Workspace</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">{body?.profile?.name || id}</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      {notice ? <p role="alert" className="text-sm text-danger">{notice}</p> : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Profile</h2>
        <p className="text-sm text-text-muted">{body?.profile?.slug} · {body?.profile?.timezone}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Plan</h2>
        <p className="text-sm text-text-muted">{body?.plan?.plan ?? "—"} · {body?.plan?.billingStatus ?? "—"}{body?.plan?.paidUntil ? ` · paid until ${body.plan.paidUntil.slice(0, 10)}` : ""}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Usage</h2>
        <p className="text-sm text-text-muted">
          {body?.usage?.conversations != null
            ? `${body.usage.conversations} of ${body.usage.cap ?? "—"} lead conversations this month`
            : `${body?.usage?.leads ?? 0} leads`}
        </p>
        {body?.usage?.trialCap ? (
          <p role="status" className="mt-1 text-sm">Trial notice: replies continue past the included conversations, and there is no overage charge.</p>
        ) : null}
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Onboarding</h2>
        <p className="text-sm text-text-muted">{body?.onboarding?.step ?? "—"} · {(body?.onboarding?.completed ?? []).join(", ") || "none"}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">WhatsApp</h2>
        <ul className="text-sm text-text-muted">
          {(body?.connections ?? []).map((row) => (
            <li key={row.phoneNumberId}>{row.displayNumber ?? row.phoneNumberId} · {row.tokenHealth}</li>
          ))}
        </ul>
        <form action={connectWhatsappManual} className="mt-3 flex flex-col gap-2">
          <p className="text-sm text-text-muted">Manual connect when Embedded Signup is not approved. The token is encrypted and is not shown again.</p>
          <input type="hidden" name="id" value={id} />
          <input name="wabaId" placeholder="WABA id" aria-label="WABA id" autoComplete="off" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <input name="phoneNumberId" placeholder="Phone number id" aria-label="Phone number id" autoComplete="off" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <input name="token" type="password" placeholder="System-user token" aria-label="System-user token" autoComplete="off" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <input name="label" placeholder="Label (optional)" aria-label="Number label" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <button className="inline-flex h-9 w-fit items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Connect manually</button>
        </form>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Templates</h2>
        <ul className="text-sm text-text-muted">
          {(body?.templates ?? []).length ? (body?.templates ?? []).map((row) => (
            <li key={`${row.name}/${row.language ?? ""}`}>{row.name} {row.language ?? ""} ({row.status}{row.error ? `: ${row.error}` : ""})</li>
          )) : <li>none</li>}
        </ul>
        <form action={submitWhatsappTemplates} className="mt-3">
          <input type="hidden" name="id" value={id} />
          <button className="inline-flex h-9 w-fit items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Submit templates</button>
        </form>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Agents</h2>
        <p className="text-sm text-text-muted">{(body?.agents ?? []).map((row) => `${row.name} ${row.phone ?? ""}`).join(", ") || "none"}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">People</h2>
        <p className="text-sm text-text-muted">{(body?.members ?? []).map((row) => `${row.email} ${row.role}`).join(", ") || "none"}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Listings</h2>
        <p className="text-sm text-text-muted">{body?.listingFeedStatus ?? "—"} · {body?.listingFeedError ?? "—"}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Knowledge</h2>
        <p className="text-sm text-text-muted">{(body?.knowledge ?? []).map((row) => `${row.title} ${row.status}${row.error ? ` ${row.error}` : ""}`).join(", ") || "none"}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Persona</h2>
        <p className="text-sm text-text-muted">{body?.persona?.tone ?? "—"}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Flags</h2>
        <p className="text-sm text-text-muted">shadow {body?.flags?.shadowMode ? "on" : "off"} · forced {body?.flags?.shadowForced ? "on" : "off"} · founding {body?.flags?.founding ? "on" : "off"}{body?.flags?.liveSince ? ` · live since ${body.flags.liveSince.slice(0, 10)}` : ""}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Consent</h2>
        <p className="text-sm text-text-muted">{body?.consent?.granted ?? 0} granted · {body?.consent?.withdrawn ?? 0} withdrawn</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Costs</h2>
        <p className="text-sm text-text-muted">{body?.costsUsd ?? 0} USD · week {body?.weekId ?? "—"}</p>
      </section>
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Audit</h2>
        <p className="text-sm text-text-muted">{(body?.audit ?? []).map((row) => row.action).join(", ") || "none"}</p>
      </section>
      </div>
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="text-sm font-medium">Actions</h2>
        <p className="text-sm text-text-muted">An invoice plan marks billing active through the period end. It does not change a Paddle price. Go live needs that active billing.</p>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="founding" />
          <input type="hidden" name="founding" value="true" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Mark founding</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="founding" />
          <input type="hidden" name="founding" value="false" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Clear founding</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="suspend" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Suspend</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="resume" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Resume</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="onboarding/reset" />
          <input type="hidden" name="step" value="whatsapp" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Reset WhatsApp step</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="templates/sync" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Sync templates</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="token-reminder/reset" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Reset token reminder</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="trial" />
          <input name="days" type="number" min={1} max={30} defaultValue={7} aria-label="Trial days" className="h-[38px] w-20 rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Extend trial</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="plan" />
          <select name="plan" defaultValue={body?.plan?.plan && body.plan.plan !== "trial" ? body.plan.plan : "growth"} aria-label="Plan" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden">
            <option value="starter">starter</option>
            <option value="growth">growth</option>
            <option value="scale">scale</option>
            <option value="enterprise">enterprise</option>
          </select>
          <input name="paidUntil" type="date" aria-label="Paid until" required className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Set invoice plan</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="mode" />
          <input type="hidden" name="mode" value="shadow" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Shadow</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="mode" />
          <input type="hidden" name="mode" value="live" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Go live</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="credits" />
          <input name="amountUsd" type="number" defaultValue={25} aria-label="Credit USD" className="h-[38px] w-24 rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <input name="reason" placeholder="Reason" aria-label="Credit reason" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Add credit</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="notes" />
          <input name="body" placeholder="Note" aria-label="Note" className="h-[38px] min-w-48 rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Save note</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="tags" />
          <input name="tag" placeholder="Tag" aria-label="Tag" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Add tag</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="export" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Export</button>
        </form>
        <form action={workspaceAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="delete" />
          <input name="confirmSlug" placeholder="Type the slug" aria-label="Confirm slug" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Delete</button>
        </form>
        <form action={workspaceAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="delete/cancel" />
          <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Restore</button>
        </form>
      </section>
    </section>
  );
}
