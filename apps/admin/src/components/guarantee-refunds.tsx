"use client";

import { useActionState, useState } from "react";
import { guaranteeReportAction, recordRefundAction } from "@/app/console-actions";
import { formatDubai } from "@/lib/format";
import type { ActionResult, GuaranteeReport, RefundRow, WorkspaceRow } from "@/lib/types";

const VERDICT: Record<GuaranteeReport["verdict"], string> = {
  refund: "Median is not under 5 minutes. The first paid month qualifies.",
  keep: "Median is under 5 minutes. No refund under the guarantee.",
  no_live_leads: "No live WhatsApp leads that month. Shadow-only months do not qualify.",
};

function minutes(ms: number | null, unanswered = false): string {
  if (unanswered) return "Unanswered";
  if (ms === null) return "—";
  return `${(ms / 60_000).toFixed(1)} min`;
}

function lastMonth(): string {
  const now = new Date(Date.now() + 4 * 3600_000);
  const year = now.getUTCMonth() === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
  const month = now.getUTCMonth() === 0 ? 12 : now.getUTCMonth();
  return `${year}-${String(month).padStart(2, "0")}`;
}

function FieldError({ result, name }: { result: ActionResult<unknown> | null; name: string }) {
  if (!result || result.ok || !result.fields?.[name]) return null;
  return <span className="field-error">{result.fields[name]}</span>;
}

function FormError({ result }: { result: ActionResult<unknown> | null }) {
  if (!result || result.ok || result.fields) return null;
  return (
    <p className="alert" role="alert">
      {result.error}
    </p>
  );
}

/**
 * The guarantee is checked and refunded by hand in Paddle. This page shows the month's live median and
 * records the adjustment id on the audit log. It never moves money.
 */
export function GuaranteeRefunds({ refunds, workspaces }: { refunds: RefundRow[]; workspaces: WorkspaceRow[] }) {
  const [report, check, checking] = useActionState<ActionResult<GuaranteeReport> | null, FormData>(guaranteeReportAction, null);
  const [recorded, record, recording] = useActionState<ActionResult<RefundRow> | null, FormData>(recordRefundAction, null);
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? "");
  const [month, setMonth] = useState(lastMonth());
  const names = new Map(workspaces.map((row) => [row.id, row.brandName || row.name]));
  const facts = report?.ok && report.data.workspace.id === workspaceId && report.data.month === month ? report.data : null;

  return (
    <div className="legacy contents">
      <div className="toolbar">
        <p className="updated">
          Refund in Paddle first, then record the adjustment id here. One guarantee refund per workspace, for the first paid month only.
        </p>
        <p className="tally">
          <strong>{refunds.length}</strong> recorded
        </p>
      </div>

      <section className="panel">
        <h2>Check a month</h2>
        <form action={check} className="inline-form">
          <label className="field">
            Workspace
            <select name="workspaceId" value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)} required>
              {workspaces.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.brandName || row.name} ({row.slug})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Month
            <input name="month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} required />
          </label>
          <button type="submit" disabled={checking || !workspaceId}>
            {checking ? "Checking…" : "Check"}
          </button>
        </form>
        <FormError result={report} />
        {facts ? (
          <>
            <dl className="facts">
              <div>
                <dt>Live leads</dt>
                <dd>{facts.leads}</dd>
              </div>
              <div>
                <dt>Unanswered</dt>
                <dd>{facts.unanswered}</dd>
              </div>
              <div>
                <dt>Strict median</dt>
                <dd>{minutes(facts.medianFirstReplyMs, facts.medianUnanswered)}</dd>
              </div>
              <div>
                <dt>Window (Dubai)</dt>
                <dd>
                  {formatDubai(facts.from)} – {formatDubai(facts.to)}
                </dd>
              </div>
              <div>
                <dt>Plan</dt>
                <dd>
                  {facts.workspace.plan ?? "—"} · {facts.workspace.billingStatus ?? "no billing"}
                </dd>
              </div>
            </dl>
            <p className={facts.verdict === "refund" ? "notice" : "updated"}>{VERDICT[facts.verdict]}</p>
            {facts.refunds.length > 0 ? <p className="alert">Already refunded: {facts.refunds.map((row) => row.adjustmentId).join(", ")}</p> : null}
          </>
        ) : null}
      </section>

      <section className="panel">
        <h2>Record a refund</h2>
        {recorded?.ok ? <p className="notice">Recorded {recorded.data.adjustmentId}.</p> : null}
        <form action={record}>
          <input type="hidden" name="workspaceId" value={workspaceId} />
          <input type="hidden" name="month" value={month} />
          <p className="updated">
            For {names.get(workspaceId) ?? "—"}, {month}.
          </p>
          <label className="field">
            Median you computed (minutes, empty if unanswered)
            <input
              key={`${workspaceId}:${month}:${facts?.medianFirstReplyMs ?? ""}`}
              name="medianMinutes"
              inputMode="decimal"
              defaultValue={facts && facts.medianFirstReplyMs !== null ? (facts.medianFirstReplyMs / 60_000).toFixed(2) : ""}
              autoComplete="off"
            />
            <FieldError result={recorded} name="medianMinutes" />
            <FieldError result={recorded} name="medianMs" />
          </label>
          <label className="field">
            Paddle adjustment id
            <input name="adjustmentId" required maxLength={80} autoComplete="off" className="mono" placeholder="adj_…" />
            <FieldError result={recorded} name="adjustmentId" />
          </label>
          <FormError result={recorded} />
          <div className="drawer-actions">
            <button type="submit" className="primary" disabled={recording || !workspaceId}>
              {recording ? "Recording…" : "Record refund"}
            </button>
          </div>
        </form>
      </section>

      {refunds.length === 0 ? (
        <div className="empty">
          <h2>No refunds recorded</h2>
          <p>Recorded guarantee refunds appear here with the Paddle adjustment id.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Recorded</th>
                <th>Workspace</th>
                <th>Month</th>
                <th>Median</th>
                <th>Adjustment</th>
                <th>By</th>
              </tr>
            </thead>
            <tbody>
              {refunds.map((row) => (
                <tr key={row.id} className="static">
                  <td>{formatDubai(row.createdAt)}</td>
                  <td>
                    <bdi dir="auto">{(row.workspaceId && names.get(row.workspaceId)) ?? row.workspaceId ?? "—"}</bdi>
                  </td>
                  <td className="mono">{row.month ?? "—"}</td>
                  <td>{row.medianMs === null ? "Unanswered" : minutes(row.medianMs)}</td>
                  <td className="mono">{row.adjustmentId ?? "—"}</td>
                  <td>{row.actorEmail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
