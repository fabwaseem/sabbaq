import { adminGet } from "@/lib/admin-fetch";
import { retryMessage } from "./actions";

export const dynamic = "force-dynamic";

export default async function ConversationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const reason = typeof query.reason === "string" ? query.reason : "";
  const loaded = await adminGet(`/v1/admin/support/conversations/${encodeURIComponent(id)}?reason=${encodeURIComponent(reason)}`);
  const body = loaded.ok ? (loaded.body as { conversation?: { leadName?: string | null; status?: string; leadPhone?: string; windowOpen?: boolean; consent?: string | null }; messages?: { id: string; direction: string; body: string; status: string }[] }) : null;
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Support</p>
        <h1 className="text-2xl font-semibold tracking-tight">{body?.conversation?.leadName || id}</h1>
      </div>
      <form method="get" className="flex gap-2">
        <input name="reason" defaultValue={reason} placeholder="Reason for opening" aria-label="Reason" className="h-9 rounded-md border border-input bg-card px-3" />
        <button className="h-9 rounded-md border border-border px-3 text-sm">Open</button>
      </form>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <p className="text-sm text-muted-foreground">{body?.conversation?.leadPhone} · {body?.conversation?.status} · window {body?.conversation?.windowOpen ? "open" : "closed"} · consent {body?.conversation?.consent ?? "none"}</p>
      <ol className="flex flex-col gap-2 text-sm">
        {(body?.messages ?? []).map((message) => (
          <li key={message.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2">
            <span>{message.direction} · {message.status} · {message.body}</span>
            {message.status === "not_sent" ? (
              <form action={retryMessage}>
                <input type="hidden" name="id" value={message.id} />
                <input type="hidden" name="conversationId" value={id} />
                <button className="h-8 rounded-md border border-border px-2 text-xs">Retry</button>
              </form>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
