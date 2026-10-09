"use client";

import { useState } from "react";
import { canPerform } from "@sabbaq/core";
import { deskSend, usePoll } from "@/lib/use-poll";
import { useProductMode } from "@/components/product-mode";
import { btnPrimary, btnSecondary, inputClass, labelClass } from "@/components/ui";
import { cn } from "@/lib/utils";

interface DeskUser {
  id: string;
  email: string;
  role: string;
  superadmin: boolean;
}

interface DeskSession {
  superadmin: boolean;
  role?: string;
  email?: string;
  workspaceId?: string;
}

export default function UsersPage() {
  const product = useProductMode();
  const session = usePoll<DeskSession>(product ? "/api/desk/session" : null, 30000);
  const users = usePoll<DeskUser[]>(product ? "/api/desk/users" : null, 8000);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState("");
  const allowed = !product || canPerform(session.data ?? {}, "users");

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    setNotice("");
    setLink("");
    try {
      const result = await deskSend("/api/desk/users/invite", "POST", { email });
      setEmail("");
      if (result.link) {
        setLink(result.link);
        setNotice("Mail isn't configured. Send this link to the manager. It works once and expires in 7 days.");
      } else {
        setNotice("Invite sent.");
      }
      users.reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not send the invite");
    }
  }

  async function remove(id: string) {
    setNotice("");
    try {
      await deskSend(`/api/desk/users/${id}`, "DELETE");
      users.reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not remove that user");
    }
  }

  async function reset(id: string) {
    setNotice("");
    setLink("");
    try {
      const result = await deskSend(`/api/desk/users/${id}/reset`, "POST");
      if (result.link) {
        setLink(result.link);
        setNotice("Mail isn't configured. Send this reset link. It works once and expires in an hour.");
      } else {
        setNotice("Reset link sent.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not create a reset link");
    }
  }

  if (!allowed) {
    return <p className="p-6 text-sm text-text-muted">Owners manage who can sign in.</p>;
  }

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <h1 className="text-[28px] font-semibold tracking-tight">People</h1>
      <p className="mt-1 max-w-xl text-sm text-text-muted">Invite a manager. They can run the inbox and settings. Billing, WhatsApp connect, and people stay with the owner.</p>
      {users.error ? <p className="mt-4 text-sm text-danger">{users.error}</p> : null}
      <ul className="mt-4 flex max-w-2xl flex-col gap-2">
        {(users.data ?? []).map((user) => (
          <li key={user.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
            <div>
              <div className="font-medium">{user.email}</div>
              <div className="text-text-muted">{user.superadmin ? "Superadmin" : user.role}</div>
            </div>
            {user.email !== session.data?.email && !user.superadmin ? (
              <div className="flex gap-2">
                <button type="button" className={btnSecondary} onClick={() => void reset(user.id)}>
                  Reset link
                </button>
                <button type="button" className={btnSecondary} onClick={() => void remove(user.id)}>
                  Remove
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <form onSubmit={(event) => void invite(event)} className="mt-6 flex max-w-md flex-col gap-3">
        <label className={labelClass}>
          Manager email
          <input className={cn(inputClass, "mt-1")} type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <button type="submit" className={cn(btnPrimary, "self-start")}>
          Invite manager
        </button>
      </form>
      {notice ? <p className="mt-4 max-w-xl text-sm">{notice}</p> : null}
      {link ? (
        <label className={cn(labelClass, "mt-3 block max-w-xl")}>
          Link
          <input className={cn(inputClass, "mt-1 font-mono text-[13px]")} readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
        </label>
      ) : null}
    </div>
  );
}
