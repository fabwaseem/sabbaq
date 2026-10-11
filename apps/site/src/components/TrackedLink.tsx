"use client";

import type { ReactNode } from "react";
import { track, type AnalyticsParams } from "@/lib/analytics";
import { AppLink } from "./AppLink";

export function TrackedLink({
  href,
  children,
  className,
  event,
  eventParams,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  event: string;
  eventParams?: AnalyticsParams;
}) {
  return (
    <AppLink
      className={className}
      href={href}
      onClick={() => track(event, eventParams)}
    >
      {children}
    </AppLink>
  );
}
