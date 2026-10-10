"use client";

import { useState, type ReactNode } from "react";

export function BillingToggle({
  monthly,
  annual,
  children,
}: {
  monthly: string;
  annual: string;
  children: ReactNode;
}) {
  const [year, setYear] = useState(false);
  return (
    <div className={year ? "is-annual" : "is-monthly"}>
      <div className="bill-toggle" role="group">
        <button type="button" aria-pressed={!year} onClick={() => setYear(false)}>
          {monthly}
        </button>
        <button type="button" aria-pressed={year} onClick={() => setYear(true)}>
          {annual}
        </button>
      </div>
      {children}
    </div>
  );
}
