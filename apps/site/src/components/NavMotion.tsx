"use client";

import { useEffect } from "react";

/** Scroll shrink, hide-on-scroll-down, and the sliding active-link indicator. */
export function NavMotion() {
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".nav");
    const links = nav?.querySelector<HTMLElement>(".links");
    const indicator = nav?.querySelector<HTMLElement>(".nav-indicator");
    if (!nav || !links || !indicator) return;

    const place = (target: HTMLElement | null) => {
      if (!target) {
        indicator.style.opacity = "0";
        return;
      }
      const parent = links.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      indicator.style.opacity = "1";
      indicator.style.width = `${box.width}px`;
      indicator.style.transform = `translateX(${box.left - parent.left}px)`;
    };

    const current = () => links.querySelector<HTMLElement>('a[aria-current="page"]');
    place(current());

    const onEnter = (event: Event) => {
      const link = (event.target as HTMLElement | null)?.closest("a");
      if (link && links.contains(link)) place(link);
    };
    const onLeave = () => place(current());
    links.addEventListener("mouseover", onEnter);
    links.addEventListener("mouseleave", onLeave);

    let last = window.scrollY;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY;
        const menuOpen = document.documentElement.classList.contains("nav-open");
        nav.classList.toggle("is-scrolled", y > 12);
        const hide = !menuOpen && y > last + 6 && y > 72;
        const show = y < last - 4 || y <= 8;
        if (hide) nav.classList.add("is-hidden");
        if (show) nav.classList.remove("is-hidden");
        last = y;
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    const resize = new ResizeObserver(() => place(current()));
    resize.observe(links);

    return () => {
      links.removeEventListener("mouseover", onEnter);
      links.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("scroll", onScroll);
      resize.disconnect();
    };
  }, []);

  return null;
}
