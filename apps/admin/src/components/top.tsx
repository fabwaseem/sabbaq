import { Seal } from "@/components/seal";

const SECTIONS = [
  { href: "/", key: "demo", label: "Demo requests" },
  { href: "/workspaces", key: "workspaces", label: "Workspaces" },
  { href: "/webhooks", key: "webhooks", label: "Webhook inbox" },
  { href: "/refunds", key: "refunds", label: "Guarantee refunds" },
] as const;

export type Section = (typeof SECTIONS)[number]["key"];

export function Top({ section, email }: { section: Section; email: string }) {
  const current = SECTIONS.find((item) => item.key === section);
  return (
    <>
      <header className="top">
        <div className="brand">
          <Seal />
          <div>
            <p className="wordmark">
              Sabbaq <bdi lang="ar">سبّاق</bdi>
            </p>
            <p className="product">{current?.label}</p>
          </div>
        </div>
        <p className="session">
          <span>Signed in</span>
          <strong>{email || "—"}</strong>
        </p>
      </header>
      <nav className="sections" aria-label="Sections">
        {SECTIONS.map((item) => (
          <a key={item.key} href={item.href} aria-current={item.key === section ? "page" : undefined}>
            {item.label}
          </a>
        ))}
      </nav>
    </>
  );
}
