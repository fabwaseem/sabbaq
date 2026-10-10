"use client";

import { useActionState, useEffect, useState } from "react";
import { createWorkspaceAction, inviteOwnerAction, openWorkspaceAction } from "@/app/console-actions";
import type { ActionResult, CreatedWorkspace, InviteResult, WorkspaceRow } from "@/lib/types";

const TOKEN_LABEL: Record<string, string> = {
  ok: "Healthy",
  expiring: "Expiring",
  expired: "Expired",
  invalid: "Invalid",
  missing: "No token",
};

const PLAN_LABEL: Record<string, string> = {
  trial: "Trial",
  starter: "Starter",
  growth: "Growth",
  scale: "Scale",
  enterprise: "Enterprise",
};

const BILLING_LABEL: Record<string, string> = {
  trialing: "Trialing",
  active: "Active",
  past_due: "Past due",
  paused: "Paused",
  canceled: "Canceled",
};

type Panel = { kind: "create" } | { kind: "invite"; row: WorkspaceRow } | null;

export function Workspaces({ rows }: { rows: WorkspaceRow[] }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [filter, setFilter] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState("");

  async function openRow(row: WorkspaceRow) {
    setOpenError("");
    setOpening(row.id);
    // Opened before the await so the popup blocker treats it as a click.
    const tab = window.open("", "_blank");
    const result = await openWorkspaceAction(row.id);
    setOpening(null);
    if (!result.ok) {
      tab?.close();
      setOpenError(result.error);
      return;
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = result.data.url;
    } else {
      window.location.href = result.data.url;
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setPanel(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const needle = filter.trim().toLowerCase();
  const visible = needle
    ? rows.filter((row) => [row.slug, row.name, row.brandName, row.id].some((value) => value.toLowerCase().includes(needle)))
    : rows;

  return (
    <div className="legacy contents">
      <div className="toolbar">
        <div className="search">
          <label className="search-label" htmlFor="workspace-filter">
            Filter
          </label>
          <input
            id="workspace-filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Slug, name, or id"
            autoComplete="off"
          />
        </div>
        <button type="button" className="primary" onClick={() => setPanel({ kind: "create" })}>
          New workspace
        </button>
        <p className="tally">
          <strong>{rows.length}</strong> {rows.length === 1 ? "workspace" : "workspaces"}
        </p>
      </div>

      {openError ? (
        <p className="alert" role="alert">
          {openError}
        </p>
      ) : null}

      {visible.length === 0 ? (
        <div className="empty">
          <h2>{rows.length === 0 ? "No workspaces yet" : "No matching workspaces"}</h2>
          <p>
            {rows.length === 0
              ? "Create one for a concierge pilot. Self-serve brokerages will appear here after they sign up."
              : "Try another slug or clear the filter."}
          </p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Brand</th>
                <th>Legal name</th>
                <th>Slug</th>
                <th>WhatsApp</th>
                <th>Token</th>
                <th>Plan</th>
                <th>Billing</th>
                <th>Simulator</th>
                <th>Id</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} className="static">
                  <td>
                    <bdi className="name" dir="auto">
                      {row.brandName || row.name}
                    </bdi>
                  </td>
                  <td>
                    <bdi dir="auto">{row.name}</bdi>
                  </td>
                  <td className="mono">{row.slug}</td>
                  <td>{row.connected ? <span className="pill pill-won">Connected</span> : <span className="pill">Not connected</span>}</td>
                  <td>
                    <span className={`pill token-${row.tokenStatus}`}>{TOKEN_LABEL[row.tokenStatus] ?? row.tokenStatus}</span>
                  </td>
                  <td>
                    {PLAN_LABEL[row.plan ?? ""] ?? row.plan ?? "—"}
                    {row.founding ? <span className="muted"> · Founding</span> : null}
                  </td>
                  <td>
                    <span className={`pill billing-${row.billingStatus ?? "none"}`}>{BILLING_LABEL[row.billingStatus ?? ""] ?? row.billingStatus ?? "None"}</span>
                    {row.shadowForced ? <span className="muted"> · Drafts only</span> : null}
                  </td>
                  <td>{row.simulatorEnabled ? "On" : "Off"}</td>
                  <td className="mono muted">{row.id}</td>
                  <td className="row-actions">
                    <button
                      type="button"
                      onClick={() => void openRow(row)}
                      disabled={opening !== null}
                      title="Opens a read-only view of this workspace for 15 minutes. Audited."
                    >
                      {opening === row.id ? "Opening…" : "View"}
                    </button>
                    <button type="button" onClick={() => setPanel({ kind: "invite", row })}>
                      Invite owner
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {panel ? (
        <div className="overlay" onClick={() => setPanel(null)}>
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="panel-title"
            className="drawer"
            onClick={(event) => event.stopPropagation()}
          >
            {panel.kind === "create" ? (
              <CreateForm onClose={() => setPanel(null)} />
            ) : (
              <InviteForm row={panel.row} onClose={() => setPanel(null)} />
            )}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function DrawerHead({ eyebrow, title, onClose }: { eyebrow: string; title: string; onClose: () => void }) {
  return (
    <header className="drawer-head">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2 id="panel-title">
          <bdi dir="auto">{title}</bdi>
        </h2>
      </div>
      <button type="button" className="ghost" onClick={onClose}>
        Close
      </button>
    </header>
  );
}

function FieldError({ result, name }: { result: ActionResult<unknown> | null; name: string }) {
  if (!result || result.ok || !result.fields?.[name]) return null;
  return <span className="field-error">{result.fields[name]}</span>;
}

function CreateForm({ onClose }: { onClose: () => void }) {
  const [result, action, pending] = useActionState<ActionResult<CreatedWorkspace> | null, FormData>(createWorkspaceAction, null);

  if (result?.ok) {
    const { workspace, invite, inviteError, inviteSkipped } = result.data;
    return (
      <>
        <DrawerHead eyebrow="Workspace created" title={workspace.brandName} onClose={onClose} />
        <dl className="facts">
          <div>
            <dt>Slug</dt>
            <dd className="mono">{workspace.slug}</dd>
          </div>
          <div>
            <dt>Mode</dt>
            <dd>{workspace.shadowMode ? "Shadow" : "Live"}</dd>
          </div>
          <div>
            <dt>Timezone</dt>
            <dd>{workspace.timezone}</dd>
          </div>
          <div>
            <dt>Id</dt>
            <dd className="mono">{workspace.id}</dd>
          </div>
        </dl>
        <InviteOutcome invite={invite} />
        {inviteError ? (
          <p className="alert" role="alert">
            The workspace exists but the owner invite failed: {inviteError}
          </p>
        ) : null}
        {inviteSkipped ? <p className="updated">The API is in demo mode, so no owner invite was sent.</p> : null}
        <div className="drawer-actions">
          <button type="button" className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </>
    );
  }

  return (
    <form action={action}>
      <DrawerHead eyebrow="Concierge pilot" title="New workspace" onClose={onClose} />
      <p className="updated">Starts in shadow mode on Asia/Dubai time. Self-serve brokerages do not use this form.</p>
      <label className="field">
        Legal name
        <input name="name" required maxLength={120} autoComplete="off" dir="auto" />
        <FieldError result={result} name="name" />
      </label>
      <label className="field">
        Brand name
        <input name="brandName" maxLength={120} autoComplete="off" dir="auto" placeholder="Defaults to the legal name" />
        <FieldError result={result} name="brandName" />
      </label>
      <label className="field">
        Slug
        <input name="slug" required maxLength={48} autoComplete="off" className="mono" placeholder="palm-crest" />
        <FieldError result={result} name="slug" />
      </label>
      <label className="field">
        Owner email (optional)
        <input name="ownerEmail" type="email" maxLength={200} autoComplete="off" />
        <FieldError result={result} name="ownerEmail" />
      </label>
      {result && !result.ok && !result.fields ? (
        <p className="alert" role="alert">
          {result.error}
        </p>
      ) : null}
      <div className="drawer-actions">
        <button type="submit" className="primary" disabled={pending}>
          {pending ? "Creating…" : "Create"}
        </button>
      </div>
    </form>
  );
}

function InviteForm({ row, onClose }: { row: WorkspaceRow; onClose: () => void }) {
  const [result, action, pending] = useActionState<ActionResult<InviteResult> | null, FormData>(inviteOwnerAction, null);

  return (
    <form action={action}>
      <DrawerHead eyebrow="Invite owner" title={row.brandName || row.name} onClose={onClose} />
      <input type="hidden" name="workspaceId" value={row.id} />
      {result?.ok ? (
        <InviteOutcome invite={result.data} />
      ) : (
        <>
          <label className="field">
            Owner email
            <input name="email" type="email" required maxLength={200} autoComplete="off" />
            <FieldError result={result} name="email" />
          </label>
          {result && !result.ok && !result.fields ? (
            <p className="alert" role="alert">
              {result.error}
            </p>
          ) : null}
        </>
      )}
      <div className="drawer-actions">
        {result?.ok ? (
          <button type="button" className="primary" onClick={onClose}>
            Done
          </button>
        ) : (
          <button type="submit" className="primary" disabled={pending}>
            {pending ? "Sending…" : "Send invite"}
          </button>
        )}
      </div>
    </form>
  );
}

function InviteOutcome({ invite }: { invite: InviteResult | null }) {
  const [copied, setCopied] = useState(false);
  if (!invite) return null;
  if (invite.emailed) return <p className="notice">Invite emailed. The link expires in 7 days.</p>;
  if (!invite.link) return <p className="notice">Invite created.</p>;
  const link = invite.link;
  return (
    <div className="notice">
      <p>Email is not configured on the API. Send this one-time link to the owner yourself. It expires in 7 days.</p>
      <code className="link-box">{link}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(link).then(() => setCopied(true));
        }}
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
