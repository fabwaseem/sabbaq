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
        <p className="sb-label">Sales</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Site</p>
      </div>
      <ul className="text-sm">
        {LINKS.map((href) => (
          <li key={href}><a href={href}>{href}</a></li>
        ))}
      </ul>
      <p className="text-sm text-text-muted">Sitemap {loaded.ok ? (body?.status ?? "—") : loaded.error} · {body?.urls ?? 0} urls · pricing {body?.pricing ? "present" : "missing"}</p>
      <form action={pingIndexNow}>
        <button type="submit" className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden text-sm">Submit IndexNow</button>
      </form>
    </section>
  );
}
