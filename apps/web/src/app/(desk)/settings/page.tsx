import { RoleGate } from "@/components/role-gate";
import { SettingsForm } from "@/components/settings-form";

export default function SettingsPage() {
  return (
    <RoleGate action="settings">
      <SettingsForm />
    </RoleGate>
  );
}
