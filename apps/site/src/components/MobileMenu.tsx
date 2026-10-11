"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { AppLink } from "./AppLink";
import { LangSwitch } from "./LangSwitch";
import { TrackedLink } from "./TrackedLink";
import type { Locale } from "@/lib/config";

type LinkItem = { href: string; label: string };

function focusable(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])")].filter(
    (node) => !node.hasAttribute("disabled") && node.tabIndex !== -1,
  );
}

export function MobileMenu({
  locale,
  links,
  ctaHref,
  ctaLabel,
  signInHref,
  signInLabel,
  langHref,
  langLabel,
  openLabel,
  closeLabel,
}: {
  locale: Locale;
  links: LinkItem[];
  ctaHref: string;
  ctaLabel: string;
  signInHref: string;
  signInLabel: string;
  langHref: string;
  langLabel: string;
  openLabel: string;
  closeLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const pathname = usePathname();

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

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
    const panel = panelRef.current;
    const previously = document.activeElement as HTMLElement | null;
    const items = () => {
      const toggle = toggleRef.current;
      const inside = panel ? focusable(panel) : [];
      return toggle ? [toggle, ...inside] : inside;
    };
    items().find((node) => node !== toggleRef.current)?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const nodes = items();
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !nodes.includes(active as HTMLElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      previously?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        className="nav-toggle"
        aria-expanded={open}
        aria-controls={open ? titleId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="burger" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="sr">{open ? closeLabel : openLabel}</span>
      </button>
      {mounted && open
        ? createPortal(
            <div
              ref={panelRef}
              id={titleId}
              className={shown ? "nav-overlay is-open" : "nav-overlay"}
              role="dialog"
              aria-modal="true"
              aria-label={openLabel}
            >
              <nav className="nav-overlay-links">
                {links.map((link) => (
                  <AppLink key={link.href} href={link.href}>
                    {link.label}
                  </AppLink>
                ))}
              </nav>
              <div className="nav-overlay-foot">
                <LangSwitch locale={locale} href={langHref} label={langLabel} />
                <AppLink className="btn btn-ghost-dark" href={signInHref}>
                  {signInLabel}
                </AppLink>
                <TrackedLink className="btn btn-primary" href={ctaHref} event="cta_start_trial" eventParams={{ section: "nav-menu", locale }}>
                  {ctaLabel}
                </TrackedLink>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
