"use client";

import { useCallback, useEffect, useState } from "react";
import { deskFailureAction } from "./desk-workspace";
import { REPLY_BURST_FOR_MS, pollInterval } from "./poll-pace";

export function usePoll<T>(path: string | null, intervalMs = 1500) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [fetchedAt, setFetchedAt] = useState(Date.now());
  const [fastUntil, setFastUntil] = useState(0);
  const every = pollInterval(Date.now(), fastUntil, intervalMs);

  const boost = useCallback((forMs = REPLY_BURST_FOR_MS) => {
    setFastUntil(Date.now() + forMs);
  }, []);

  useEffect(() => {
    if (fastUntil <= Date.now()) return;
    const timer = window.setTimeout(() => setFastUntil(0), fastUntil - Date.now());
    return () => window.clearTimeout(timer);
  }, [fastUntil]);

  useEffect(() => {
    if (!path) return;
    let stop = false;
    const load = async () => {
      try {
        const response = await fetch(path, { cache: "no-store" });
        if (!response.ok) {
          const text = await response.text();
          const failure = deskFailureAction(text, window.location.pathname);
          if (failure.redirect) {
            window.location.assign("/admin");
            return;
          }
          throw new Error(failure.message ?? text);
        }
        const json = (await response.json()) as T;
        if (!stop) {
          setData(json);
          setFetchedAt(Date.now());
          setError("");
        }
      } catch (err) {
        if (!stop) setError(err instanceof Error ? err.message : "Request failed");
      }
    };
    void load();
    const timer = setInterval(load, every);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [path, every]);

  return { data, error, fetchedAt, reload: () => setFetchedAt(Date.now()), boost };
}

export async function deskSend(path: string, method: string, body?: unknown) {
  const response = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const failure = deskFailureAction(text, window.location.pathname);
    if (failure.redirect) window.location.assign("/admin");
    throw new Error(failure.message || json?.message || json?.error || text || "Request failed");
  }
  return json;
}
