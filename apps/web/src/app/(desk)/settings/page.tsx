import { RoleGate } from "@/components/desk/role-gate";
import { SettingsForm } from "@/components/desk/settings-form";

export default function SettingsPage() {
  return (
    <RoleGate action="settings">
      <SettingsForm />
    </RoleGate>
  );
}
