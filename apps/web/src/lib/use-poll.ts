"use client";

import { useEffect, useState } from "react";

export function usePoll<T>(path: string | null, intervalMs = 1500) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [fetchedAt, setFetchedAt] = useState(Date.now());

  useEffect(() => {
    if (!path) return;
    let stop = false;
    const load = async () => {
      try {
        const response = await fetch(path, { cache: "no-store" });
        if (!response.ok) throw new Error(await response.text());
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
    const timer = setInterval(load, intervalMs);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [path, intervalMs]);

  return { data, error, fetchedAt, reload: () => setFetchedAt(Date.now()) };
}

export async function deskSend(path: string, method: string, body?: unknown) {
  const response = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(json?.message || json?.error || text || "Request failed");
  return json;
}
