"use client";

import { canPerform, type DeskAction } from "@sabbaq/core";
import { usePoll } from "@/lib/use-poll";
import { copy } from "@/lib/i18n";
import { usePrefs } from "../preferences";
import { useProductMode } from "../product-mode";

/** Hides a page the signed-in role cannot use. The API refuses the calls either way. */
export function RoleGate({ action, children }: { action: DeskAction; children: React.ReactNode }) {
  const product = useProductMode();
  const { locale } = usePrefs();
  const session = usePoll<{ superadmin: boolean; role?: string }>(product ? "/api/desk/session" : null, 30000);
  if (!product) return <>{children}</>;
  if (!session.data) return null;
  if (!canPerform(session.data, action)) {
    return <p className="p-6 text-sm text-text-muted">{copy(locale).roleGated}</p>;
  }
  return <>{children}</>;
}
