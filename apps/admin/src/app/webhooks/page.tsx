import { Top } from "@/components/top";
import { WebhookInbox } from "@/components/webhook-inbox";
import { listWebhookEvents } from "@/lib/api";
import { currentOperator } from "@/lib/operator";
import type { WebhookRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function WebhooksPage() {
  const operator = await currentOperator();
  let rows: WebhookRow[] = [];
  let loadError = "";
  if (!operator) loadError = "Sign-in required";
  else {
    try {
      rows = await listWebhookEvents(operator);
    } catch (err) {
      loadError = err instanceof Error ? err.message : "Could not load webhook events";
    }
  }

  return (
    <main className="shell">
      <Top section="webhooks" email={operator?.email ?? ""} />
      {loadError ? (
        <p className="alert banner" role="alert">
          {loadError}
        </p>
      ) : (
        <WebhookInbox rows={rows} />
      )}
    </main>
  );
}
