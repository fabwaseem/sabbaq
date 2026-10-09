import { GuaranteeRefunds } from "@/components/guarantee-refunds";
import { Top } from "@/components/top";
import { listRefunds, listWorkspaces } from "@/lib/api";
import { currentOperator } from "@/lib/operator";
import type { RefundRow, WorkspaceRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function RefundsPage() {
  const operator = await currentOperator();
  let refunds: RefundRow[] = [];
  let workspaces: WorkspaceRow[] = [];
  let loadError = "";
  if (!operator) loadError = "Sign-in required";
  else {
    try {
      [refunds, workspaces] = await Promise.all([listRefunds(operator), listWorkspaces(operator)]);
    } catch (err) {
      loadError = err instanceof Error ? err.message : "Could not load refunds";
    }
  }

  return (
    <main className="shell">
      <Top section="refunds" email={operator?.email ?? ""} />
      {loadError ? (
        <p className="alert banner" role="alert">
          {loadError}
        </p>
      ) : (
        <GuaranteeRefunds refunds={refunds} workspaces={workspaces} />
      )}
    </main>
  );
}
