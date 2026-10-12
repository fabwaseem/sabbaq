import { MetricsBoard } from "@/components/reports/metrics-board";
import { RoleGate } from "@/components/desk/role-gate";

export default function MetricsPage() {
  return (
    <RoleGate action="settings">
      <MetricsBoard />
    </RoleGate>
  );
}
