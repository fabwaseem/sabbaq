import type { HTMLAttributes, ReactNode, Ref } from "react";

/** One max-width. Pages add a modifier class, never a second width. */
export function Container({
  className,
  style,
  children,
  ref,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} {...rest} className={["wrap", className].filter(Boolean).join(" ")} style={style}>
      {children}
    </div>
  );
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

/**
 * Column count that does not leave a single card on the last row.
 * 5 becomes 3+2, 7 becomes 4+3. `.sb-grid` then centres that shorter row.
 */
export function balanceCols(count: number): 2 | 3 | 4 | 5 {
  if (count === 4 || count === 2) return 2;
  if (count === 5) return 3;
  if (count === 7 || count === 8) return 4;
  if (count > 0 && count % 3 === 0) return 3;
  if (count > 0 && count % 2 === 0) return 2;
  return 3;
}

/** Shared grid. The hook class comes first so tests can match `class="route-grid"`. */
export function Grid({
  cols = 2,
  className,
  children,
}: {
  cols?: 2 | 3 | 4 | 5;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={[className, "sb-grid"].filter(Boolean).join(" ")} data-cols={cols}>
      {children}
    </div>
  );
}
