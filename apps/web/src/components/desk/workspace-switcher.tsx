"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { roleLabelKey } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import { usePrefs } from "../preferences";

interface WorkspaceOption {
  id: string;
  name: string;
  role: string;
}

/** The sidebar workspace card. With two or more memberships it opens a menu that re-signs the session. */
export function WorkspaceSwitcher({
  enabled,
  currentId,
  className,
  children,
}: {
  enabled: boolean;
  currentId?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const { data } = usePoll<WorkspaceOption[]>(enabled ? "/api/desk/session/workspaces" : null, 60000);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement | null>(null);
  const options = Array.isArray(data) ? data : [];

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function choose(id: string) {
    if (busy) return;
    if (id === currentId) {
      setOpen(false);
      return;
    }
    setBusy(id);
    setError("");
    try {
      const response = await fetch("/api/session/workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workspaceId: id }),
      });
      if (!response.ok) {
        setError(t.switchFailed);
        setBusy(null);
        return;
      }
      // A full load drops every poll cached for the old workspace.
      window.location.assign("/");
    } catch {
      setError(t.switchFailed);
      setBusy(null);
    }
  }

  if (!enabled || options.length < 2) return <div className={className}>{children}</div>;

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t.switchWorkspace}
        onClick={() => setOpen((value) => !value)}
        className={cn(className, "w-full text-start transition-colors hover:bg-surface-sunken")}
      >
        {children}
        <ChevronsUpDown className="ms-auto h-4 w-4 shrink-0 text-text-muted" strokeWidth={1.75} />
      </button>
      {open ? (
        <ul role="listbox" aria-label={t.switchWorkspace} className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-border bg-surface py-1 shadow-lg">
          {options.map((option) => (
            <li key={option.id} role="option" aria-selected={option.id === currentId}>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void choose(option.id)}
                className="flex w-full items-center gap-2 px-3 py-2 text-start text-[13px] hover:bg-surface-sunken disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span lang={/[A-Za-z]/.test(option.name) ? "en" : undefined} className="block truncate font-medium">
                    {option.name}
                  </span>
                  <span className="block text-[11px] text-text-muted">{t[roleLabelKey(option.role)]}</span>
                </span>
                {option.id === currentId ? <Check className="h-4 w-4 shrink-0" strokeWidth={1.75} /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="mt-1 px-1 text-[12px] text-danger">{error}</p> : null}
    </div>
  );
}
