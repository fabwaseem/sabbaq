"use client";

import { useState } from "react";
import { Rich } from "./Rich";

export function FaqList({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="faq-list">
      {items.map((item, index) => {
        const on = open === index;
        return (
          <div className={on ? "faq-item is-open" : "faq-item"} key={item.q}>
            <h3>
              <button
                type="button"
                id={`faq-b-${index}`}
                aria-expanded={on}
                aria-controls={`faq-p-${index}`}
                onClick={() => setOpen(on ? null : index)}
              >
                <span>{item.q}</span>
                <i aria-hidden="true" />
              </button>
            </h3>
            <div className="faq-panel" id={`faq-p-${index}`} role="region" aria-labelledby={`faq-b-${index}`}>
              <div>
                <p>
                  <Rich html={item.a} />
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
