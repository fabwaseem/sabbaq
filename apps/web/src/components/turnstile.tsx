"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (loading) return loading;
  loading = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile missing")));
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("turnstile blocked"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export type TurnstileAction = "signup" | "magic" | "forgot" | "resend" | "google";

/**
 * Cloudflare Turnstile. With no site key the widget is absent and `token` is
 * empty; the API decides whether that is allowed. Tokens are single use, so
 * call `reset` after every submit.
 */
export function useTurnstile(action: TurnstileAction, locale: "en" | "ar") {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
  const holder = useRef<HTMLDivElement | null>(null);
  const widget = useRef<string | null>(null);
  const [token, setToken] = useState("");

  useEffect(() => {
    if (!siteKey || !holder.current) return;
    let cancelled = false;
    const element = holder.current;
    loadTurnstile()
      .then((api) => {
        if (cancelled) return;
        widget.current = api.render(element, {
          sitekey: siteKey,
          action,
          language: locale,
          theme: "auto",
          callback: (value: string) => setToken(value),
          "expired-callback": () => setToken(""),
          "error-callback": () => setToken(""),
        });
      })
      .catch(() => setToken(""));
    return () => {
      cancelled = true;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
      setToken("");
    };
  }, [siteKey, action, locale]);

  const reset = useCallback(() => {
    setToken("");
    if (widget.current && window.turnstile) window.turnstile.reset(widget.current);
  }, []);

  const element = siteKey ? <div ref={holder} className="mt-4 flex min-h-[65px] justify-center" /> : null;
  return { element, token, reset, required: Boolean(siteKey) };
}
