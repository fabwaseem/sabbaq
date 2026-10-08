"use client";

import { useState } from "react";
import { deskSend, usePoll } from "@/lib/use-poll";
import { btnPrimary, inputClass, labelClass } from "@/components/ui";
import { cn } from "@/lib/utils";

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
  const poll = usePoll<WorkspaceRow[]>("/api/desk/admin/workspaces", 8000);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [brandName, setBrandName] = useState("");
  const [notice, setNotice] = useState("");

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setNotice("");
    try {
      await deskSend("/api/desk/admin/workspaces", "POST", { name, slug, brandName });
      setName("");
      setSlug("");
      setBrandName("");
      setNotice("Workspace created.");
      poll.reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not create the workspace");
    }
  }

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <h1 className="text-[28px] font-semibold tracking-tight">Workspaces</h1>
      <p className="mt-1 text-sm text-text-muted">Superadmin only. The demo workspace stays on the Palm Crest seed.</p>
      {poll.error ? <p className="mt-4 text-sm text-danger">{poll.error}</p> : null}
      <ul className="mt-4 flex max-w-2xl flex-col gap-2">
        {(poll.data ?? []).map((row) => (
          <li key={row.id} className="rounded-lg border border-border bg-surface px-4 py-3 text-sm">
            <div className="font-medium">{row.brandName}</div>
            <div className="text-text-muted">
              {row.name} · {row.slug}
              {row.connected ? ` · WhatsApp ${row.tokenStatus ?? "connected"}` : " · no WhatsApp"}
              {row.simulatorEnabled ? " · simulator on" : ""}
            </div>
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
        <button type="submit" className={cn(btnPrimary, "self-start")}>
          Create workspace
        </button>
        {notice ? <p className="text-sm">{notice}</p> : null}
      </form>
    </div>
  );
}
