"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveDemoRequest } from "@/app/actions";
import { formatDubai, formatRelative, waMeHref } from "@/lib/format";
import { DEMO_STATUSES, STATUS_LABEL, type DemoItem, type DemoList } from "@/lib/types";

export function Desk({ data, q, status }: { data: DemoList | null; q: string; status: string }) {
  const router = useRouter();
  const [items, setItems] = useState(data?.items ?? []);
  const [newCount, setNewCount] = useState(data?.newCount ?? 0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState("new");
  const [draftNotes, setDraftNotes] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setItems(data?.items ?? []);
    setNewCount(data?.newCount ?? 0);
  }, [data]);

  const selected = items.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setSelectedId(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function open(item: DemoItem) {
    setSelectedId(item.id);
    setDraftStatus(item.status);
    setDraftNotes(item.notes ?? "");
    setError("");
  }

  function save() {
    if (!selected) return;
    const previous = selected.status;
    setError("");
    startTransition(async () => {
      const result = await saveDemoRequest(selected.id, draftStatus, draftNotes);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setItems((current) => current.map((item) => (item.id === result.item.id ? result.item : item)));
      setNewCount((count) => adjustNewCount(count, previous, result.item.status));
      setDraftStatus(result.item.status);
      setDraftNotes(result.item.notes ?? "");
      router.refresh();
    });
  }

  const pristineEmpty = !q && !status && (data?.total ?? 0) === 0;

  return (
    <div className="legacy contents">
      <div className="toolbar">
        <form className="search" action="/" method="get">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <label className="search-label" htmlFor="q">
            Search
          </label>
          <input
            id="q"
            name="q"
            defaultValue={q}
            placeholder="Name, brokerage, or phone"
            autoComplete="off"
          />
          <button type="submit">Search</button>
        </form>
        <div className="filters" role="tablist" aria-label="Status">
          <FilterChip href={hrefFor({ q })} current={!status}>
            All
          </FilterChip>
          {DEMO_STATUSES.map((value) => (
            <FilterChip key={value} href={hrefFor({ q, status: value })} current={status === value}>
              {STATUS_LABEL[value]}
            </FilterChip>
          ))}
        </div>
        <p className="tally">
          <strong>{newCount}</strong> new
          {data ? <span>{data.total === 1 ? "1 request" : `${data.total} requests`}</span> : null}
        </p>
      </div>

      {items.length === 0 ? (
        <div className="empty">
          <h2>{pristineEmpty ? "No demo requests yet" : "No matching requests"}</h2>
          <p>
            {pristineEmpty
              ? "Enquiries from getsabbaq.com will show up here, newest first."
              : "Try another status or clear the search."}
          </p>
          {!pristineEmpty ? (
            <a className="text-link" href="/">
              Clear filters
            </a>
          ) : null}
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Brokerage</th>
                <th>WhatsApp</th>
                <th>Team size</th>
                <th>Portal leads / month</th>
                <th>Created</th>
                <th>Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const href = waMeHref(item.whatsapp);
                return (
                  <tr key={item.id} onClick={() => open(item)} data-selected={item.id === selectedId}>
                    <td>
                      <bdi className="name" dir="auto">
                        {item.name}
                      </bdi>
                    </td>
                    <td>
                      <bdi dir="auto">{item.brokerage}</bdi>
                    </td>
                    <td>
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()}>
                          {item.whatsapp}
                        </a>
                      ) : (
                        item.whatsapp
                      )}
                    </td>
                    <td className="mono">{item.agents}</td>
                    <td>
                      <bdi dir="auto">{item.leadVolume || "—"}</bdi>
                    </td>
                    <td className="when">
                      <span>{formatDubai(item.createdAt)}</span>
                      <span>{formatRelative(item.createdAt)}</span>
                    </td>
                    <td>
                      <StatusPill status={item.status} />
                    </td>
                    <td className="notes">
                      <bdi dir="auto">{item.notes || "—"}</bdi>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data && data.total > data.pageSize ? (
        <nav className="pager" aria-label="Pages">
          {data.page > 1 ? (
            <a href={hrefFor({ q, status, page: data.page - 1 })}>Previous</a>
          ) : (
            <span>Previous</span>
          )}
          <span>
            Page {data.page} of {Math.max(1, Math.ceil(data.total / data.pageSize))}
          </span>
          {data.page * data.pageSize < data.total ? (
            <a href={hrefFor({ q, status, page: data.page + 1 })}>Next</a>
          ) : (
            <span>Next</span>
          )}
        </nav>
      ) : null}

      {selected ? (
        <div className="overlay" onClick={() => setSelectedId(null)}>
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-title"
            className="drawer"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="drawer-head">
              <div>
                <p className="eyebrow">Demo request</p>
                <h2 id="drawer-title">
                  <bdi dir="auto">{selected.name}</bdi>
                </h2>
                <p className="brokerage">
                  <bdi dir="auto">{selected.brokerage}</bdi>
                </p>
              </div>
              <button type="button" className="ghost" onClick={() => setSelectedId(null)}>
                Close
              </button>
            </header>
            <dl className="facts">
              <div>
                <dt>WhatsApp</dt>
                <dd>
                  {waMeHref(selected.whatsapp) ? (
                    <a href={waMeHref(selected.whatsapp) ?? undefined} target="_blank" rel="noopener noreferrer">
                      {selected.whatsapp}
                    </a>
                  ) : (
                    selected.whatsapp
                  )}
                </dd>
              </div>
              <div>
                <dt>Team size</dt>
                <dd className="mono">{selected.agents}</dd>
              </div>
              <div>
                <dt>Portal leads / month</dt>
                <dd>
                  <bdi dir="auto">{selected.leadVolume || "—"}</bdi>
                </dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>
                  {formatDubai(selected.createdAt)}
                  <span className="muted"> {formatRelative(selected.createdAt)}</span>
                </dd>
              </div>
            </dl>
            <label className="field" htmlFor="status">
              Status
              <select id="status" value={draftStatus} onChange={(event) => setDraftStatus(event.target.value)}>
                {DEMO_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {STATUS_LABEL[value]}
                  </option>
                ))}
                {DEMO_STATUSES.includes(draftStatus as (typeof DEMO_STATUSES)[number]) ? null : (
                  <option value={draftStatus}>{draftStatus}</option>
                )}
              </select>
            </label>
            <label className="field" htmlFor="notes">
              Notes
              <textarea
                id="notes"
                value={draftNotes}
                onChange={(event) => setDraftNotes(event.target.value)}
                rows={6}
                maxLength={2000}
                dir="auto"
              />
            </label>
            <p className="updated">
              {selected.updatedBy
                ? `Last updated by ${selected.updatedBy} · ${formatDubai(selected.updatedAt)} · ${formatRelative(selected.updatedAt)}`
                : "No edits yet"}
            </p>
            {error ? (
              <p className="alert" role="alert">
                {error}
              </p>
            ) : null}
            <div className="drawer-actions">
              <button type="button" className="primary" onClick={save} disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </button>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function FilterChip({ href, current, children }: { href: string; current: boolean; children: string }) {
  return (
    <a href={href} aria-current={current ? "page" : undefined}>
      {children}
    </a>
  );
}

function StatusPill({ status }: { status: string }) {
  const known = status in STATUS_LABEL;
  return <span className={known ? `pill pill-${status}` : "pill"}>{STATUS_LABEL[status] ?? status}</span>;
}

function hrefFor(next: { q?: string; status?: string; page?: number }) {
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.status) params.set("status", next.status);
  if (next.page && next.page > 1) params.set("page", String(next.page));
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

function adjustNewCount(count: number, previous: string, next: string) {
  if (previous === "new" && next !== "new") return Math.max(0, count - 1);
  if (previous !== "new" && next === "new") return count + 1;
  return count;
}
