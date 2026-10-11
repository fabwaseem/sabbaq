import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { productMode, type OnboardingView } from "@sabbaq/core";
import { Shell } from "@/components/desk/shell";
import { brokerageTitle } from "@/lib/brand";
import { onboardingRedirectPath } from "@/lib/onboarding";
import { readSession, type SessionClaims } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const title = await brokerageTitle();
  return title === "Sabbaq" ? { title: { absolute: "Sabbaq" } } : { title };
}

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  if (productMode()) {
    const jar = await cookies();
    const raw = jar.get("awwal_session")?.value;
    const session = readSession(raw);
    if (!session) redirect("/login");
    const dest = await onboardingDest(raw, session);
    if (dest) redirect(dest);
  }
  return (
    <Suspense fallback={null}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

/** Owners with a required step still open land in the standalone wizard. A failed lookup leaves the desk usable. */
async function onboardingDest(raw: string | undefined, session: SessionClaims): Promise<string | null> {
  if (session.superadmin || session.impersonating || session.role !== "owner" || !session.workspaceId.trim()) return null;
  try {
    const response = await fetch(`${process.env.API_URL || "http://127.0.0.1:3001"}/v1/onboarding`, {
      headers: {
        "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal",
        ...(raw ? { "x-desk-session": raw } : {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    const view = (await response.json()) as OnboardingView;
    return onboardingRedirectPath({
      superadmin: session.superadmin,
      role: session.role,
      impersonating: session.impersonating,
      view,
    });
  } catch {
    return null;
  }
}
