import type { ReactNode } from "react";

/** One max-width. Pages add a modifier class, never a second width. */
export function Container({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={["wrap", className].filter(Boolean).join(" ")}>{children}</div>;
}

type SectionVariant = "band" | "hero" | "prose" | "plain";

/** One vertical rhythm. `band` is the marketing section. `prose` is a document block. */
export function Section({
  id,
  className,
  labelledBy,
  variant = "band",
  children,
}: {
  id?: string;
  className?: string;
  labelledBy?: string;
  variant?: SectionVariant;
  children: ReactNode;
}) {
  const base = variant === "hero" ? "hero" : variant === "prose" ? "sec-prose" : variant === "plain" ? "" : "sec";
  const cls = [base, className].filter(Boolean).join(" ");
  return (
    <section id={id} className={cls || undefined} aria-labelledby={labelledBy}>
      {children}
    </section>
  );
}

/** Pill, heading and lede. Centred unless a home section asks for start. */
export function SectionHeader({
  kicker,
  title,
  lede,
  align = "center",
  layout,
  as = "h2",
  id,
  className,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  align?: "center" | "start";
  layout?: "row";
  as?: "h1" | "h2";
  id?: string;
  className?: string;
}) {
  const Tag = as;
  return (
    <div className={["sec-head", align === "center" ? "is-center" : "", layout === "row" ? "row" : "", className].filter(Boolean).join(" ")}>
      {kicker ? <span className="kick">{kicker}</span> : null}
      <Tag className={as === "h2" ? "h2" : undefined} id={id}>
        {title}
      </Tag>
      {lede ? <p className="lede">{lede}</p> : null}
    </div>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={["card", className].filter(Boolean).join(" ")}>{children}</div>;
}

export function DarkCard({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={["card-dark", className].filter(Boolean).join(" ")}>{children}</div>;
}

/** Shared grid. The hook class comes first so tests can match `class="route-grid"`. */
export function Grid({
  cols = 2,
  className,
  children,
}: {
  cols?: 2 | 3;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={[className, "sb-grid"].filter(Boolean).join(" ")} data-cols={cols}>
      {children}
    </div>
  );
}
