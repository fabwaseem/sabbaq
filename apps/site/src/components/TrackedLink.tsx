"use client";

import type { AnchorHTMLAttributes, ReactNode } from "react";
import { track, type AnalyticsParams } from "@/lib/analytics";

export function TrackedLink({
  event,
  eventParams,
  children,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  event: string;
  eventParams?: AnalyticsParams;
  children: ReactNode;
}) {
  return (
    <a
      {...props}
      onClick={(click) => {
        track(event, eventParams);
        props.onClick?.(click);
      }}
    >
      {children}
    </a>
  );
}
