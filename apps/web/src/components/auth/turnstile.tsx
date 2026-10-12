"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const LOAD_TIMEOUT_MS = 8_000;
const EXECUTE_TIMEOUT_MS = 120_000;

interface TurnstileApi {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  execute(id: string): void;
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

export type TurnstileAction = "signup" | "magic" | "forgot" | "resend" | "login";

interface Pending {
  resolve: (token: string) => void;
  reject: (error: Error) => void;
}

/**
 * Managed Turnstile that runs on submit (`execution: execute`, `appearance: interaction-only`).
 * The slot stays empty until Cloudflare needs a person. Place it directly above the submit button.
 * `active: false` does not load the script — login uses that until the API asks for a check.
 * Google sign-in does not use this hook.
 */
export function useTurnstile(action: TurnstileAction, locale: "en" | "ar", options?: { active?: boolean }) {
  const active = options?.active !== false;
  const siteKey = active ? (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim() : "";
  const holder = useRef<HTMLDivElement | null>(null);
  const widget = useRef<string | null>(null);
  const ready = useRef<Promise<string> | null>(null);
  const pending = useRef<Pending | null>(null);
  const inflight = useRef<Promise<string> | null>(null);
  const [interactive, setInteractive] = useState(false);
  const [failed, setFailed] = useState(false);
  const [armed, setArmed] = useState(false);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    if (!siteKey || !armed || !holder.current) return;
    let cancelled = false;
    const element = holder.current;
    let resolveReady: (id: string) => void = () => undefined;
    let rejectReady: (error: Error) => void = () => undefined;
    ready.current = new Promise<string>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const loadTimer = window.setTimeout(() => {
      if (cancelled || widget.current) return;
      setFailed(true);
      rejectReady(new Error("turnstile timeout"));
    }, LOAD_TIMEOUT_MS);
    loadTurnstile()
      .then((api) => {
        if (cancelled) return;
        window.clearTimeout(loadTimer);
        widget.current = api.render(element, {
          sitekey: siteKey,
          action,
          language: locale,
          theme: "auto",
          appearance: "interaction-only",
          execution: "execute",
          retry: "auto",
          "retry-interval": 8000,
          "refresh-expired": "auto",
          size: "normal",
          callback: (value: string) => {
            setFailed(false);
            const wait = pending.current;
            pending.current = null;
            wait?.resolve(value);
          },
          "expired-callback": () => {
            const id = widget.current;
            if (pending.current && id && window.turnstile) {
              try {
                window.turnstile.reset(id);
                window.turnstile.execute(id);
              } catch {
                pending.current.reject(new Error("turnstile expired"));
                pending.current = null;
                setFailed(true);
              }
            }
          },
          "error-callback": () => {
            setFailed(true);
            pending.current?.reject(new Error("turnstile error"));
            pending.current = null;
          },
          "timeout-callback": () => {
            setFailed(true);
            pending.current?.reject(new Error("turnstile timeout"));
            pending.current = null;
          },
          "before-interactive-callback": () => setInteractive(true),
        });
        if (widget.current) resolveReady(widget.current);
        else rejectReady(new Error("turnstile missing"));
      })
      .catch((error: unknown) => {
        window.clearTimeout(loadTimer);
        if (cancelled) return;
        setFailed(true);
        rejectReady(error instanceof Error ? error : new Error("turnstile blocked"));
      });
    return () => {
      cancelled = true;
      window.clearTimeout(loadTimer);
      pending.current?.reject(new Error("turnstile reset"));
      pending.current = null;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
      ready.current = null;
      setInteractive(false);
    };
  }, [siteKey, action, locale, generation, armed]);

  const execute = useCallback(async () => {
    if (!siteKey) return "";
    if (inflight.current) return inflight.current;
    const run = (async () => {
      setFailed(false);
      setArmed(true);
      const started = Date.now();
      while (!ready.current) {
        if (Date.now() - started > 1000) throw new Error("turnstile missing");
        await new Promise((resolve) => window.setTimeout(resolve, 16));
      }
      const id = await Promise.race([
        ready.current,
        new Promise<string>((_, reject) => {
          window.setTimeout(() => reject(new Error("turnstile timeout")), LOAD_TIMEOUT_MS);
        }),
      ]);
      return await new Promise<string>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          if (pending.current) {
            pending.current = null;
            setFailed(true);
            reject(new Error("turnstile timeout"));
          }
        }, EXECUTE_TIMEOUT_MS);
        pending.current = {
          resolve: (token) => {
            window.clearTimeout(timer);
            resolve(token);
          },
          reject: (error) => {
            window.clearTimeout(timer);
            reject(error);
          },
        };
        try {
          window.turnstile?.execute(id);
        } catch (error) {
          window.clearTimeout(timer);
          pending.current = null;
          setFailed(true);
          reject(error instanceof Error ? error : new Error("turnstile error"));
        }
      });
    })().finally(() => {
      inflight.current = null;
    });
    inflight.current = run;
    return run;
  }, [siteKey]);

  const reset = useCallback(() => {
    setInteractive(false);
    setArmed(false);
    if (widget.current && window.turnstile) window.turnstile.reset(widget.current);
  }, []);

  const retry = useCallback(() => {
    setFailed(false);
    setInteractive(false);
    setArmed(false);
    loading = null;
    setGeneration((value) => value + 1);
  }, []);

  const t = copy(locale);
  // Render into a real 300×65 box. A zero-size parent makes the challenge stay a 1px iframe.
  // The box stays invisible until Cloudflare asks for a person, then it sits above the button.
  const shown = interactive || failed;
  const slot = siteKey ? (
    <div className={cn("w-full", shown ? "mb-3" : armed ? "pointer-events-none mb-3 h-[65px] overflow-hidden opacity-0" : "h-0 overflow-hidden")}>
      <div ref={holder} className="h-[65px] w-full max-w-[300px]" />
      {failed ? (
        <button type="button" onClick={retry} className="mt-2 text-start text-[13px] text-danger underline">
          {t.captchaRetry}
        </button>
      ) : null}
    </div>
  ) : null;

  return { slot, required: Boolean(siteKey), execute, reset, retry, failed };
}

/** Runs the check when the site key is set. A thrown or empty result leaves the button free to try again. */
export async function takeTurnstileToken(human: {
  required: boolean;
  execute: () => Promise<string>;
}): Promise<{ ok: true; token: string } | { ok: false }> {
  if (!human.required) return { ok: true, token: "" };
  try {
    const token = (await human.execute()).trim();
    return token ? { ok: true, token } : { ok: false };
  } catch {
    return { ok: false };
  }
}
