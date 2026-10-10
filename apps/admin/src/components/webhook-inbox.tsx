"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { retryWebhookAction } from "@/app/console-actions";
import { formatDubai, formatRelative } from "@/lib/format";
import type { WebhookRow } from "@/lib/types";

export function WebhookInbox({ rows }: { rows: WebhookRow[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [retried, setRetried] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [, startTransition] = useTransition();

  function retry(id: string) {
    setError("");
    setBusyId(id);
    startTransition(async () => {
      const result = await retryWebhookAction(id);
      setBusyId(null);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setRetried((current) => new Set(current).add(id));
      router.refresh();
    });
  }

  return (
    <div className="legacy contents">
      <div className="toolbar">
        <p className="updated">
          Failed and dead Meta and Paddle deliveries. Retry puts the row back to pending and queues it on pg-boss.
        </p>
        <p className="tally">
          <strong>{rows.length}</strong> unresolved
        </p>
      </div>
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <div className="empty">
          <h2>Nothing stuck</h2>
          <p>Every webhook delivery has been processed.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Source</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Last error</th>
                <th>Received</th>
                <th>Next attempt</th>
                <th>Workspace</th>
                <th>Id</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const done = retried.has(row.id);
                return (
                  <tr key={row.id} className="static">
                    <td>{row.provider === "paddle" ? "Paddle" : "WhatsApp"}</td>
                    <td>
                      <span className={row.status === "dead" ? "pill pill-lost" : "pill pill-new"}>{done ? "pending" : row.status}</span>
                    </td>
                    <td className="mono">{row.attempts}</td>
                    <td className="notes" title={row.lastError ?? undefined}>
                      <span>{row.lastError || "—"}</span>
                    </td>
                    <td className="when">
                      <span>{formatDubai(row.receivedAt)}</span>
                      <span>{formatRelative(row.receivedAt)}</span>
                    </td>
                    <td className="when">
                      <span>{formatDubai(row.nextAttemptAt)}</span>
                    </td>
                    <td className="mono">{row.workspaceId ?? "unresolved"}</td>
                    <td className="mono muted">{row.id}</td>
                    <td>
                      <button type="button" onClick={() => retry(row.id)} disabled={busyId !== null || done}>
                        {busyId === row.id ? "Retrying…" : done ? "Queued" : "Retry"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
