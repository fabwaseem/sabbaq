"use client";

import { canPerform } from "@sabbaq/core";
import { CostsBoard } from "@/components/costs-board";
import { useProductMode } from "@/components/product-mode";
import { usePoll } from "@/lib/use-poll";

export default function CostsPage() {
  const product = useProductMode();
  const session = usePoll<{ superadmin?: boolean; role?: string }>(product ? "/api/desk/session" : null, 30000);
  if (product && session.data && !canPerform(session.data, "billing")) {
    return <p className="p-6 text-sm text-text-muted">Owners manage billing.</p>;
  }
  return <CostsBoard />;
}
