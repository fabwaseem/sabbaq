import { adminGet } from "@/lib/admin-fetch";
import { pingIndexNow } from "./actions";

export const dynamic = "force-dynamic";

const LINKS = [
  "https://getsabbaq.com/en/pricing",
  "https://getsabbaq.com/en/terms",
  "https://getsabbaq.com/en/privacy",
  "https://getsabbaq.com/en/refund",
  "https://getsabbaq.com/ar/pricing",
  "https://getsabbaq.com/ar/terms",
  "https://getsabbaq.com/ar/privacy",
  "https://getsabbaq.com/ar/refund",
  "https://app.getsabbaq.com/signup",
];

export default async function SitePage() {
  const loaded = await adminGet("/v1/admin/site/sitemap");
  const body = loaded.ok ? (loaded.body as { status?: string; urls?: number; pricing?: boolean }) : null;
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Sales</p>
        <h1 className="text-2xl font-semibold tracking-tight">Site</h1>
      </div>
      <ul className="text-sm">
        {LINKS.map((href) => (
          <li key={href}><a href={href}>{href}</a></li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">Sitemap {loaded.ok ? (body?.status ?? "—") : loaded.error} · {body?.urls ?? 0} urls · pricing {body?.pricing ? "present" : "missing"}</p>
      <form action={pingIndexNow}>
        <button type="submit" className="rounded-md border px-2 py-1 text-sm">Submit IndexNow</button>
      </form>
    </section>
  );
}
