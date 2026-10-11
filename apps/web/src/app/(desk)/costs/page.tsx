"use client";

import Link from "next/link";
import { canPerform } from "@sabbaq/core";
import { CostsBoard } from "@/components/reports/costs-board";
import { usePrefs } from "@/components/preferences";
import { useProductMode } from "@/components/product-mode";
import { copy } from "@/lib/i18n";
import { usePoll } from "@/lib/use-poll";

export default function CostsPage() {
  const product = useProductMode();
  const { locale } = usePrefs();
  const t = copy(locale);
  const session = usePoll<{ superadmin?: boolean; role?: string }>(product ? "/api/desk/session" : null, 30000);
  if (product && session.data && !canPerform(session.data, "billing")) {
    return <p className="p-6 text-sm text-text-muted">Owners manage billing.</p>;
  }
  return (
    <>
      {product ? (
        <p className="px-5 pt-4 text-sm text-text-muted sm:px-6">
          {t.onboarding.billing.costsNote}{" "}
          <Link href="/billing" className="font-medium text-text underline underline-offset-2">
            {t.onboarding.billing.pageTitle}
          </Link>
        </p>
      ) : null}
      <CostsBoard />
    </>
  );
}
