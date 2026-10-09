import { MetricsBoard } from "@/components/metrics-board";
import { RoleGate } from "@/components/role-gate";

export default function MetricsPage() {
  return (
    <RoleGate action="settings">
      <MetricsBoard />
    </RoleGate>
  );
}
