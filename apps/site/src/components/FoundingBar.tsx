"use client";

import { useState } from "react";
import { AppLink } from "./AppLink";

export function FoundingBar({
  bar,
  chip,
  linkLabel,
  href,
  closeLabel,
}: {
  bar: string;
  chip: string | null;
  linkLabel: string;
  href: string;
  closeLabel: string;
}) {
  const [shown, setShown] = useState(true);
  if (!shown) return null;
  return (
    <div className="founding-bar">
      <p>
        {bar}
        {chip ? (
          <>
            {" "}
            <bdi className="chip tnum">{chip}</bdi>
          </>
        ) : null}
      </p>
      <AppLink href={href}>{linkLabel}</AppLink>
      <button type="button" onClick={() => setShown(false)}>
        {closeLabel}
      </button>
    </div>
  );
}
