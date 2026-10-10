"use client";

import { useState } from "react";
import { canPerform } from "@sabbaq/core";
import { deskSend, usePoll } from "@/lib/use-poll";
import { useProductMode } from "@/components/product-mode";
import { usePrefs } from "@/components/preferences";
import { btnPrimary, btnSecondary, inputClass, labelClass } from "@/components/ui";
import { roleLabelKey } from "@/lib/account";
import { copy } from "@/lib/i18n";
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

type InviteRole = "manager" | "agent";

export default function UsersPage() {
  const product = useProductMode();
  const { locale } = usePrefs();
  const t = copy(locale);
  const session = usePoll<DeskSession>(product ? "/api/desk/session" : null, 30000);
  const users = usePoll<DeskUser[]>(product ? "/api/desk/users" : null, 8000);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<InviteRole>("manager");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const allowed = !product || canPerform(session.data ?? {}, "users");

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice("");
    setLink("");
    try {
      const result = (await deskSend("/api/desk/users/invite", "POST", {
        email: email.trim(),
        role,
        ...(role === "agent" && phone.trim() ? { phone: phone.trim() } : {}),
      })) as {
        link?: string;
        added?: boolean;
      };
      setEmail("");
      setPhone("");
      if (result.added) {
        setNotice(t.inviteAdded);
      } else if (result.link) {
        setLink(result.link);
        setNotice(t.inviteLinkNotice);
      } else {
        setNotice(t.inviteSent);
      }
      users.reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t.inviteFailed);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setNotice("");
    setLink("");
    try {
      await deskSend(`/api/desk/users/${id}`, "DELETE");
      users.reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t.removeFailed);
    }
  }

  async function reset(id: string) {
    setNotice("");
    setLink("");
    try {
      const result = (await deskSend(`/api/desk/users/${id}/reset`, "POST")) as { link?: string };
      if (result.link) {
        setLink(result.link);
        setNotice(t.resetLinkNotice);
      } else {
        setNotice(t.resetSent);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t.resetFailed);
    }
  }

  if (!allowed) {
    return <p className="p-6 text-sm text-text-muted">{t.ownersOnly}</p>;
  }

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <h1 className="text-[28px] font-semibold tracking-tight">{t.people}</h1>
      <p className="mt-1 max-w-xl text-sm text-text-muted">{t.peopleLede}</p>
      {users.error ? <p className="mt-4 text-sm text-danger">{users.error}</p> : null}
      <ul className="mt-4 flex max-w-2xl flex-col gap-2">
        {(users.data ?? []).map((user) => (
          <li key={user.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
            <div className="min-w-0">
              <bdi dir="ltr" className="block truncate font-medium">
                {user.email}
              </bdi>
              <div className="text-text-muted">{t[roleLabelKey(user.role, user.superadmin)]}</div>
            </div>
            {user.email !== session.data?.email && !user.superadmin ? (
              <div className="flex gap-2">
                <button type="button" className={btnSecondary} onClick={() => void reset(user.id)}>
                  {t.resetLinkButton}
                </button>
                <button type="button" className={btnSecondary} onClick={() => void remove(user.id)}>
                  {t.removeMember}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <form onSubmit={(event) => void invite(event)} className="mt-6 flex max-w-md flex-col gap-3">
        <label className={labelClass}>
          {t.inviteEmail}
          <input
            className={cn(inputClass, "mt-1")}
            type="email"
            dir="ltr"
            required
            maxLength={200}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <fieldset>
          <legend className={labelClass}>{t.inviteRole}</legend>
          <div className="mt-1 flex gap-2">
            {(["manager", "agent"] as const).map((value) => (
              <label
                key={value}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm",
                  role === value ? "border-text bg-surface-sunken font-medium" : "border-border text-text-muted",
                )}
              >
                <input type="radio" name="role" value={value} checked={role === value} onChange={() => setRole(value)} className="sr-only" />
                {t[roleLabelKey(value)]}
              </label>
            ))}
          </div>
        </fieldset>
        {role === "agent" ? (
          <label className={labelClass}>
            {t.invitePhone}
            <input
              className={cn(inputClass, "mt-1")}
              type="tel"
              dir="ltr"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+971501234567"
              maxLength={20}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
            />
            <span className="mt-1 block text-[12.5px] font-normal text-text-muted">{t.invitePhoneHint}</span>
          </label>
        ) : null}
        <button type="submit" className={cn(btnPrimary, "self-start")} disabled={busy}>
          {busy ? t.sending : t.inviteSubmit}
        </button>
      </form>
      {notice ? <p className="mt-4 max-w-xl text-sm">{notice}</p> : null}
      {link ? (
        <label className={cn(labelClass, "mt-3 block max-w-xl")}>
          {t.linkLabel}
          <input className={cn(inputClass, "mt-1 font-mono text-[13px]")} readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
        </label>
      ) : null}
    </div>
  );
}
