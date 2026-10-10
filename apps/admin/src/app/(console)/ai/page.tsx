import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

export default async function AiPage() {
  const loaded = await adminGet("/v1/admin/ai");
  const body = loaded.ok ? (loaded.body as { provider?: string; killLlm?: boolean; geminiDisclosed?: boolean; guards?: string[] }) : null;
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">AI</p>
        <h1 className="text-2xl font-semibold tracking-tight">Models</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <p className="text-sm text-muted-foreground">Effective provider {body?.provider ?? "—"} · Gemini {body?.geminiDisclosed ? "disclosed" : "not disclosed"} · kill {body?.killLlm ? "on" : "off"}</p>
      <p className="text-sm text-muted-foreground">Guards {(body?.guards ?? []).join(", ") || "—"}</p>
    </section>
  );
}
