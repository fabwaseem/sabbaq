"use client";

import type { AnchorHTMLAttributes, ReactNode } from "react";
import { track, type AnalyticsParams } from "@/lib/analytics";
import { AppLink } from "./AppLink";

export function TrackedLink({
  event,
  eventParams,
  children,
  href = "",
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  event: string;
  eventParams?: AnalyticsParams;
  children: ReactNode;
}) {
  return (
    <AppLink
      href={href}
      {...props}
      onClick={(click) => {
        track(event, eventParams);
        props.onClick?.(click);
      }}
    >
      {children}
    </AppLink>
  );
}
