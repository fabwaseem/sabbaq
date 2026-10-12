import { useId, type ReactNode } from "react";
import { Info } from "../Icons";

export function InfoTip({ label, children, side = "above" }: { label: string; children: ReactNode; side?: "above" | "below" }) {
  const id = useId();
  return (
    <span className={side === "below" ? "info-tip is-below" : "info-tip"}>
      <button type="button" className="info-tip-btn" aria-label={label} aria-describedby={id}>
        <Info />
      </button>
      <span id={id} className="info-tip-pop" role="tooltip">
        {children}
      </span>
    </span>
  );
}
