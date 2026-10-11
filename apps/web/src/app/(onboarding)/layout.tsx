import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { productMode } from "@sabbaq/core";
import { OnboardingFrame } from "@/components/onboarding/onboarding-frame";
import { readSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  if (productMode()) {
    const jar = await cookies();
    if (!readSession(jar.get("awwal_session")?.value)) redirect("/login");
  }
  return <OnboardingFrame>{children}</OnboardingFrame>;
}
