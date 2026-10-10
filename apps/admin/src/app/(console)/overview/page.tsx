import { headers } from "next/headers";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const email = (await headers()).get("x-sabbaq-email")?.trim() ?? "";
  return (
    <section className="flex max-w-2xl flex-col gap-3">
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Overview</p>
      <h1 className="text-2xl font-semibold tracking-tight">{email || "No Access email"}</h1>
      <p className="text-sm text-muted-foreground">Signed in through Cloudflare Access. The rest of the console is still being built.</p>
    </section>
  );
}
