import { Suspense } from "react";
import { notFound } from "next/navigation";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { RoleGate } from "@/components/desk/role-gate";
import { wizardStep } from "@/lib/onboarding";

export default async function OnboardingStepPage({ params }: { params: Promise<{ step: string }> }) {
  const step = wizardStep((await params).step);
  if (!step) notFound();
  return (
    <RoleGate action="settings">
      <Suspense fallback={null}>
        <OnboardingWizard step={step} />
      </Suspense>
    </RoleGate>
  );
}
