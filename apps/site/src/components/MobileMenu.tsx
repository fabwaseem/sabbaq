"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AppLink } from "./AppLink";
import { Arrow } from "./Icons";
import { TrackedLink } from "./TrackedLink";
import type { Locale } from "@/lib/config";

type LinkItem = { href: string; label: string };

export function MobileMenu({
  locale,
  links,
  ctaHref,
  ctaLabel,
  openLabel,
  closeLabel,
}: {
  locale: Locale;
  links: LinkItem[];
  ctaHref: string;
  ctaLabel: string;
  openLabel: string;
  closeLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    document.documentElement.classList.toggle("nav-open", open);
    return () => document.documentElement.classList.remove("nav-open");
  }, [open]);

  useEffect(() => {
    if (!open) {
      setShown(false);
      return;
    }
    const frame = requestAnimationFrame(() => setShown(true));
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="nav-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="burger" aria-hidden="true">
          <i />
          <i />
        </span>
        <span className="sr">{open ? closeLabel : openLabel}</span>
      </button>
      {mounted && open
        ? createPortal(
            <div className={shown ? "nav-overlay is-open" : "nav-overlay"} role="dialog" aria-modal="true" aria-label={openLabel}>
              <nav className="nav-overlay-links">
                {links.map((link) => (
                  <AppLink
                    key={link.href}
                    href={link.href}
                    onClick={() => {
                      window.setTimeout(() => setOpen(false), 0);
                    }}
                  >
                    {link.label}
                  </AppLink>
                ))}
              </nav>
              <TrackedLink
                className="btn btn-primary"
                href={ctaHref}
                event="cta_book_demo"
                eventParams={{ section: "nav-menu", locale }}
                onClick={() => {
            window.setTimeout(() => setOpen(false), 0);
          }}
              >
                {ctaLabel}
                <span className="ic-nest">
                  <Arrow />
                </span>
              </TrackedLink>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
