"use client";

import { useState } from "react";
import { deskSend, usePoll } from "@/lib/use-poll";
import { useProductMode } from "@/components/product-mode";
import { btnPrimary, btnSecondary, btnSm, inputClass, labelClass } from "@/components/ui";
import { cn } from "@/lib/utils";

interface DeadLetter {
  id: string;
  workspaceId: string | null;
  status: string;
  attempts: number;
  lastError: string | null;
  receivedAt: string;
  processedAt: string | null;
  nextAttemptAt: string;
}

interface WorkspaceRow {
  id: string;
  slug: string;
  name: string;
  brandName: string;
  connected: boolean;
  tokenStatus?: string;
  simulatorEnabled: boolean;
}

export default function AdminPage() {
  const product = useProductMode();
  const poll = usePoll<WorkspaceRow[]>("/api/desk/admin/workspaces", 8000);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [brandName, setBrandName] = useState("");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [ownerWorkspace, setOwnerWorkspace] = useState(product ? "" : "demo");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteWorkspace, setInviteWorkspace] = useState("");
  const [deadTick, setDeadTick] = useState(0);
  const dead = usePoll<{ events: DeadLetter[] }>(`/api/desk/admin/superadmin/webhook-events?tick=${deadTick}`, 15000);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setNotice("");
    setLink("");
    try {
      const created = await deskSend("/api/desk/admin/workspaces", "POST", {
        name,
        slug,
        brandName,
        ...(product && ownerEmail.trim() ? { ownerEmail: ownerEmail.trim() } : {}),
      });
      setName("");
      setSlug("");
      setBrandName("");
      setOwnerEmail("");
      if (created.invite?.link) {
        setLink(created.invite.link);
        setNotice("Workspace created. Mail isn't configured, so send this owner invite yourself. It works once and expires in 7 days.");
      } else if (created.invite?.emailed) {
        setNotice("Workspace created. The owner invite was emailed.");
      } else {
        setNotice("Workspace created.");
      }
      poll.reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not create the workspace");
    }
  }

  async function createOwner(event: React.FormEvent) {
    event.preventDefault();
    setNotice("");
    try {
      await deskSend("/api/desk/admin/users", "POST", {
        email: ownerEmail,
        password: ownerPassword,
        workspaceId: ownerWorkspace,
      });
      setOwnerEmail("");
      setOwnerPassword("");
      setNotice("Owner login created.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not create the owner");
    }
  }

  async function openWorkspace(workspaceId: string) {
    setNotice("");
    try {
      await deskSend("/api/workspace", "POST", { workspaceId });
      window.location.href = "/";
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not open that workspace");
    }
  }

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <h1 className="text-[28px] font-semibold tracking-tight">Workspaces</h1>
      <p className="mt-1 text-sm text-text-muted">
        {product ? "Superadmin only. Create a brokerage and invite its owner." : "Superadmin only. The demo workspace stays on the Palm Crest seed."}
      </p>
      {poll.error ? <p className="mt-4 text-sm text-danger">{poll.error}</p> : null}
      <ul className="mt-4 flex max-w-2xl flex-col gap-2">
        {(poll.data ?? []).map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
            <div>
              <div className="font-medium">{row.brandName}</div>
              <div className="text-text-muted">
                {row.name} · {row.slug}
                {row.connected ? ` · WhatsApp ${row.tokenStatus ?? "connected"}` : " · no WhatsApp"}
                {row.simulatorEnabled ? " · simulator on" : ""}
              </div>
            </div>
            <button type="button" className={btnPrimary} onClick={() => void openWorkspace(row.id)}>
              Open
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={(event) => void create(event)} className="mt-6 flex max-w-md flex-col gap-3">
        <label className={labelClass}>
          Legal name
          <input className={cn(inputClass, "mt-1")} value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        <label className={labelClass}>
          Brand name
          <input className={cn(inputClass, "mt-1")} value={brandName} onChange={(event) => setBrandName(event.target.value)} required />
        </label>
        <label className={labelClass}>
          Slug
          <input className={cn(inputClass, "mt-1 font-mono")} value={slug} onChange={(event) => setSlug(event.target.value)} required />
        </label>
        {product ? (
          <label className={labelClass}>
            Owner email
            <input className={cn(inputClass, "mt-1")} type="email" value={ownerEmail} onChange={(event) => setOwnerEmail(event.target.value)} placeholder="Optional" />
          </label>
        ) : null}
        <button type="submit" className={cn(btnPrimary, "self-start")}>
          Create workspace
        </button>
      </form>
      {product ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setNotice("");
            setLink("");
            void deskSend("/api/desk/admin/invites", "POST", { email: inviteEmail, workspaceId: inviteWorkspace })
              .then((result) => {
                setInviteEmail("");
                if (result.link) {
                  setLink(result.link);
                  setNotice("Mail isn't configured. Send this owner invite. It works once and expires in 7 days.");
                } else {
                  setNotice("Owner invite sent.");
                }
              })
              .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not invite the owner"));
          }}
          className="mt-8 flex max-w-md flex-col gap-3"
        >
          <h2 className="text-2xl font-semibold">Invite an owner</h2>
          <label className={labelClass}>
            Email
            <input className={cn(inputClass, "mt-1")} type="email" required value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} />
          </label>
          <label className={labelClass}>
            Workspace
            <select className={cn(inputClass, "mt-1")} required value={inviteWorkspace} onChange={(event) => setInviteWorkspace(event.target.value)}>
              <option value="">Choose</option>
              {(poll.data ?? []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.slug}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={cn(btnPrimary, "self-start")}>
            Send invite
          </button>
        </form>
      ) : null}
      {link ? (
        <label className={cn(labelClass, "mt-4 block max-w-xl")}>
          Invite link
          <input className={cn(inputClass, "mt-1 font-mono text-[13px]")} readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
        </label>
      ) : null}
      {product ? null : (
      <form onSubmit={(event) => void createOwner(event)} className="mt-8 flex max-w-md flex-col gap-3">
        <h2 className="text-2xl font-semibold">Owner login</h2>
        <p className="text-sm text-text-muted">Creates a brokerage owner. The demo password still signs in to the demo desk.</p>
        <label className={labelClass}>
          Email
          <input className={cn(inputClass, "mt-1")} type="email" value={ownerEmail} onChange={(event) => setOwnerEmail(event.target.value)} required />
        </label>
        <label className={labelClass}>
          Password
          <input className={cn(inputClass, "mt-1")} type="password" minLength={8} value={ownerPassword} onChange={(event) => setOwnerPassword(event.target.value)} required />
        </label>
        <label className={labelClass}>
          Workspace
          <select className={cn(inputClass, "mt-1")} value={ownerWorkspace} onChange={(event) => setOwnerWorkspace(event.target.value)}>
            <option value="demo">demo</option>
            {(poll.data ?? []).filter((row) => row.id !== "demo").map((row) => (
              <option key={row.id} value={row.id}>
                {row.slug}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={cn(btnPrimary, "self-start")}>
          Create owner
        </button>
        {notice ? <p className="text-sm">{notice}</p> : null}
      </form>
      )}
      {product && notice ? <p className="mt-4 max-w-xl text-sm">{notice}</p> : null}
      <section className="mt-10 max-w-3xl">
        <h2 className="text-2xl font-semibold">Webhook inbox</h2>
        <p className="mt-1 text-sm text-text-muted">Failed and dead WhatsApp deliveries. Payload bodies stay in the database.</p>
        {dead.error ? <p className="mt-3 text-sm text-danger">{dead.error}</p> : null}
        {(dead.data?.events.length ?? 0) === 0 && !dead.error ? <p className="mt-3 text-sm text-text-muted">No failed events.</p> : null}
        <ul className="mt-3 flex flex-col gap-2">
          {(dead.data?.events ?? []).map((row) => (
            <li key={row.id} className="rounded-lg border border-border bg-surface px-4 py-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-mono text-[13px]">{row.id}</div>
                  <div className="text-text-muted">
                    {row.status} · {row.attempts} attempts · {row.workspaceId ?? "no workspace"}
                  </div>
                  {row.lastError ? <div className="mt-1 break-words text-danger">{row.lastError}</div> : null}
                  <div className="mt-1 text-text-muted">
                    received {row.receivedAt} · next {row.nextAttemptAt}
                    {row.processedAt ? ` · processed ${row.processedAt}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  className={cn(btnSecondary, btnSm)}
                  onClick={() => {
                    setNotice("");
                    void deskSend(`/api/desk/admin/superadmin/webhook-events/${row.id}/retry`, "POST")
                      .then(() => {
                        setNotice("Webhook event queued again.");
                        setDeadTick((value) => value + 1);
                      })
                      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not retry"));
                  }}
                >
                  Retry
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
