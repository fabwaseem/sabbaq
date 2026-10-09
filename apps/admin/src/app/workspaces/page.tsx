import { Top } from "@/components/top";
import { Workspaces } from "@/components/workspaces";
import { listWorkspaces } from "@/lib/api";
import { currentOperator } from "@/lib/operator";
import type { WorkspaceRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function WorkspacesPage() {
  const operator = await currentOperator();
  let rows: WorkspaceRow[] = [];
  let loadError = "";
  if (!operator) loadError = "Sign-in required";
  else {
    try {
      rows = await listWorkspaces(operator);
    } catch (err) {
      loadError = err instanceof Error ? err.message : "Could not load workspaces";
    }
  }

  return (
    <main className="shell">
      <Top section="workspaces" email={operator?.email ?? ""} />
      {loadError ? (
        <p className="alert banner" role="alert">
          {loadError}
        </p>
      ) : (
        <Workspaces rows={rows} />
      )}
    </main>
  );
}
