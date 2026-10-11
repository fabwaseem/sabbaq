import { Inbox } from "@/components/desk/inbox";
import { OnboardingChecklist } from "@/components/onboarding/onboarding-checklist";

export default function InboxPage() {
  return (
    <div className="flex h-full flex-col">
      <OnboardingChecklist />
      <div className="min-h-0 flex-1">
        <Inbox />
      </div>
    </div>
  );
}
