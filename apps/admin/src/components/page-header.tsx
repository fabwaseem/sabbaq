import type { ReactNode } from "react";
import { pageTitle } from "@/components/ui";

export function PageHeader({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="sb-label">{kicker}</p>
        <p className={pageTitle}>{title}</p>
      </div>
      {children}
    </header>
  );
}
