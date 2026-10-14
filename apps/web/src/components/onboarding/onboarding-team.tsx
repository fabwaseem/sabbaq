"use client";

import { DEFAULT_SLA_MINUTES } from "@sabbaq/core";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Star, Trash2 } from "lucide-react";
import type { Copy } from "@/lib/i18n";
import { AGENT_TEMPLATE_CSV, SPECIALITY_TAGS, approverMatchesManager, csvErrorText, errorField, fill, nameHint, slaInput, teamSaveIssue, type CsvRowError } from "@/lib/onboarding";
import type { Agent, Settings } from "@/lib/types";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import type { FieldError, StepFormHandle } from "./onboarding-profile";
import { deskJson } from "./onboarding-request";
import { btnPrimary, btnSecondary, inputClass, labelClass } from "../ui";

interface PeopleForm {
  managerName: string;
  managerPhone: string;
  approverName: string;
  approverPhone: string;
  approverSame: boolean;
  sla: string;
}

interface AgentDraft {
  name: string;
  phone: string;
  languages: Array<"en" | "ar">;
  areas: string[];
  specialities: string[];
  isFallback: boolean;
}

interface ImportPlan {
  valid: boolean;
  errors: CsvRowError[];
  toCreate: string[];
  toUpdate: string[];
  limit?: number;
  activeAfter?: number;
  overLimit?: boolean;
  imported?: number;
}

const EMPTY_DRAFT: AgentDraft = { name: "", phone: "", languages: ["en", "ar"], areas: [], specialities: [], isFallback: false };

function peopleOf(settings: Settings): PeopleForm {
  const approverPhone = settings.approverPhone ?? "";
  const managerPhone = settings.managerPhone ?? "";
  return {
    managerName: settings.managerName ?? "",
    managerPhone,
    approverName: settings.approverName ?? "",
    approverPhone,
    approverSame: approverMatchesManager(managerPhone, approverPhone),
    sla: String(settings.slaMinutes ?? DEFAULT_SLA_MINUTES),
  };
}

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export const TeamStep = forwardRef<StepFormHandle, { t: Copy; external: FieldError | null }>(function TeamStep({ t, external }, ref) {
  const m = t.onboarding.team;
  const errors = t.onboarding.errors;
  const settings = usePoll<Settings>("/api/desk/settings", 60000);
  const session = usePoll<{ email?: string }>("/api/desk/session", 60000);
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [people, setPeople] = useState<PeopleForm | null>(null);
  const [draft, setDraft] = useState<AgentDraft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState<string | null>(null);
  const [agentError, setAgentError] = useState<FieldError | null>(null);
  const [peopleError, setPeopleError] = useState<FieldError | null>(null);
  const [csv, setCsv] = useState<{ text: string; plan: ImportPlan } | null>(null);
  const [csvNote, setCsvNote] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitePhone, setInvitePhone] = useState("");
  const [inviteNotice, setInviteNotice] = useState("");
  const nameInput = useRef<HTMLInputElement | null>(null);
  const agentsRef = useRef<Agent[] | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const areaNames = settings.data?.areas?.map((area) => area.name) ?? [];

  const load = useCallback(async () => {
    const result = await deskJson<Agent[]>("/api/desk/agents", "GET");
    if (result.ok) {
      const rows = Array.isArray(result.data) ? result.data : [];
      agentsRef.current = rows;
      setAgents(rows);
    }
  }, []);

  function hold(work: () => Promise<void>): Promise<void> {
    const run = work().finally(() => {
      if (inflight.current === run) inflight.current = null;
    });
    inflight.current = run;
    return run;
  }

  useEffect(() => {
    let run: Promise<void> | null = null;
    run = load().finally(() => {
      if (run && inflight.current === run) inflight.current = null;
    });
    inflight.current = run;
  }, [load]);

  useEffect(() => {
    if (!people && settings.data) setPeople(peopleOf(settings.data));
  }, [people, settings.data]);

  useEffect(() => {
    if (!external) return;
    const field = errorField(external.field);
    if (field === "managerPhone" || field === "approverPhone") setPeopleError(external);
    else setAgentError(external);
  }, [external]);

  const describe = (error: FieldError) => error.message || fill(errors[error.code], { limit: error.limit ?? 5 });

  useImperativeHandle(
    ref,
    () => ({
      async save() {
        if (inflight.current) await inflight.current;
        if (!people) return { code: "generic", field: null };
        const sla = slaInput(people.sla);
        if (sla === null) {
          const error: FieldError = { code: "generic", field: "sla" };
          setPeopleError(error);
          return error;
        }
        const rows = agentsRef.current;
        const issue = teamSaveIssue({
          activeAgents: rows ? rows.filter((agent) => agent.active).length : 1,
          fallbackAgents: rows ? rows.filter((agent) => agent.active && agent.isFallback).length : 1,
          managerPhone: people.managerPhone,
          approverPhone: people.approverPhone,
          approverSame: people.approverSame,
        });
        if (issue) {
          const error: FieldError = issue;
          if (issue.field === "managerPhone" || issue.field === "approverPhone") setPeopleError(error);
          else setAgentError(error);
          return error;
        }
        setPeopleError(null);
        setAgentError(null);
        const result = await deskJson<Settings>("/api/desk/settings", "PUT", {
          managerName: people.managerName.trim(),
          managerPhone: people.managerPhone.trim(),
          approverName: people.approverSame ? people.managerName.trim() : people.approverName.trim(),
          approverPhone: people.approverSame ? people.managerPhone.trim() : people.approverPhone.trim(),
          slaMinutes: sla,
        });
        if (!result.ok) {
          setPeopleError(result.error);
          return result.error;
        }
        setPeople(peopleOf(result.data));
        return true;
      },
    }),
    [people],
  );

  async function inviteLogin(event: React.FormEvent) {
    event.preventDefault();
    if (busy !== null || !inviteEmail.trim()) return;
    setBusy("invite");
    setInviteNotice("");
    const result = await deskJson<{ link?: string; added?: boolean }>("/api/desk/users/invite", "POST", {
      email: inviteEmail.trim(),
      role: "agent",
      ...(invitePhone.trim() ? { phone: invitePhone.trim() } : {}),
    });
    setBusy(null);
    if (!result.ok) {
      setInviteNotice(t.inviteFailed);
      return;
    }
    setInviteEmail("");
    setInvitePhone("");
    if (result.data.added) setInviteNotice(t.inviteAdded);
    else if (result.data.link) setInviteNotice(`${t.inviteLinkNotice} ${result.data.link}`);
    else setInviteNotice(t.inviteSent);
  }

  async function addAgent(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    await hold(async () => {
      setBusy("add");
      setAgentError(null);
      const result = await deskJson<Agent>("/api/desk/agents", "POST", {
        ...draft,
        name: draft.name.trim(),
        phone: draft.phone.trim(),
        isFallback: draft.isFallback || !agentsRef.current?.some((agent) => agent.isFallback),
      });
      setBusy(null);
      if (!result.ok) {
        setAgentError(result.error);
        return;
      }
      setDraft({ ...EMPTY_DRAFT, languages: draft.languages });
      await load();
    });
  }

  async function patchAgent(id: string, patch: Record<string, unknown>) {
    if (busy) return;
    setBusy(id);
    setAgentError(null);
    const result = await deskJson<Agent>(`/api/desk/agents/${encodeURIComponent(id)}`, "PATCH", patch);
    setBusy(null);
    if (!result.ok) setAgentError(result.error);
    await load();
  }

  async function removeAgent(id: string) {
    if (busy) return;
    setBusy(id);
    setAgentError(null);
    const result = await deskJson<{ ok: boolean }>(`/api/desk/agents/${encodeURIComponent(id)}`, "DELETE");
    setBusy(null);
    if (!result.ok) setAgentError(result.error);
    await load();
  }

  async function checkFile(file: File | null) {
    setCsv(null);
    setCsvNote("");
    if (!file) return;
    if (file.size > 1_000_000) {
      setCsvNote(fill(errors.file_too_large, { limit: 1 }));
      return;
    }
    const text = await file.text();
    const result = await deskJson<ImportPlan>("/api/desk/agents/import?mode=dry-run", "POST", { csv: text });
    if (!result.ok) {
      setCsvNote(describe(result.error));
      return;
    }
    setCsv({ text, plan: result.data });
  }

  async function applyFile() {
    if (!csv || busy) return;
    setBusy("csv");
    const result = await deskJson<ImportPlan>("/api/desk/agents/import?mode=apply", "POST", { csv: csv.text, confirm: true });
    setBusy(null);
    if (!result.ok) {
      setCsvNote(describe(result.error));
      return;
    }
    setCsv(null);
    setCsvNote(fill(m.csvDone, { count: result.data.imported ?? 0 }));
    await load();
  }

  const fallback = agents?.find((agent) => agent.isFallback && agent.active);
  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(AGENT_TEMPLATE_CSV)}`;
  const agentField = errorField(agentError?.field);
  const peopleField = errorField(peopleError?.field);

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="agents-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="agents-title" className="text-[15px] font-semibold">
            {m.agents}
          </h2>
          {fallback ? (
            <a href={`#agent-${fallback.id}`} className="text-[13px] text-text-muted underline-offset-2 hover:underline">
              {fill(m.fallbackLink, { name: fallback.name })}
            </a>
          ) : agents?.length ? (
            <span className="text-[13px] text-danger">{m.noFallback}</span>
          ) : null}
        </div>
        <p className="mt-1 text-[13px] text-text-muted">{m.routing}</p>

        {agents === null ? (
          <div className="mt-4 h-16 animate-pulse rounded-md bg-surface-sunken" aria-busy="true" />
        ) : agents.length === 0 ? (
          <div className="mt-4 rounded-md border border-dashed border-border-strong p-4 text-sm">
            <p className="text-text-muted">{m.empty}</p>
            <button
              type="button"
              className={cn(btnSecondary, "mt-3")}
              onClick={() => {
                setDraft({ ...draft, isFallback: true });
                nameInput.current?.focus();
              }}
            >
              {m.addSelf}
            </button>
          </div>
        ) : (
          <ul className="mt-4 flex flex-col divide-y divide-border rounded-md border border-border">
            {agents.map((agent) => (
              <li key={agent.id} id={`agent-${agent.id}`} className={cn("flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm", !agent.active && "opacity-60")}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{agent.name}</span>
                    {agent.isFallback ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-fg">
                        <Star className="h-3 w-3" strokeWidth={2} />
                        {m.fallback}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px] text-text-muted">
                    <bdi dir="ltr" className="font-mono">
                      {agent.phone}
                    </bdi>
                    <span>{agent.languages.map((lang) => (lang === "ar" ? t.arabic : t.english)).join(" · ")}</span>
                    <span>{agent.areas.length ? agent.areas.join(", ") : m.anyArea}</span>
                    {agent.specialities?.length ? (
                      <span>
                        {agent.specialities
                          .map((tag) => (tag in m.specialityLabels ? m.specialityLabels[tag as keyof typeof m.specialityLabels] : tag))
                          .join(m.listSeparator)}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {!agent.isFallback && agent.active ? (
                    <button type="button" className={cn(btnSecondary, "h-8 px-2.5 text-[12.5px]")} disabled={busy !== null} onClick={() => void patchAgent(agent.id, { isFallback: true })}>
                      {m.makeFallback}
                    </button>
                  ) : null}
                  <label className="flex items-center gap-1.5 text-[12.5px]">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={agent.active}
                      disabled={busy !== null}
                      onChange={(event) => void patchAgent(agent.id, { active: event.target.checked })}
                    />
                    {agent.active ? m.active : m.inactive}
                  </label>
                  <button
                    type="button"
                    className="grid h-8 w-8 place-items-center rounded-md text-text-muted hover:bg-surface-sunken hover:text-danger"
                    aria-label={`${m.remove} ${agent.name}`}
                    disabled={busy !== null}
                    onClick={() => void removeAgent(agent.id)}
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={(event) => void addAgent(event)} className="mt-4 grid gap-3 rounded-md bg-bg p-4 sm:grid-cols-2" noValidate>
          <label className={labelClass}>
            {m.name}
            <input
              ref={nameInput}
              className={cn(inputClass, "mt-1.5")}
              maxLength={80}
              required
              placeholder={agents?.length === 0 ? nameHint(session.data?.email, settings.data?.managerName) || undefined : undefined}
              value={draft.name}
              aria-invalid={agentField === "name"}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
          <label className={labelClass}>
            {m.phone}
            <input
              className={cn(inputClass, "mt-1.5 font-mono")}
              dir="ltr"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              maxLength={24}
              placeholder="+971 50 123 4567"
              value={draft.phone}
              aria-invalid={agentField === "phone"}
              onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
            />
          </label>
          <fieldset>
            <legend className={labelClass}>{m.languages}</legend>
            <div className="mt-1.5 flex gap-4">
              {(["en", "ar"] as const).map((lang) => (
                <label key={lang} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={draft.languages.includes(lang)}
                    onChange={() => setDraft({ ...draft, languages: (["en", "ar"] as const).filter((item) => (item === lang ? !draft.languages.includes(item) : draft.languages.includes(item))) })}
                  />
                  {lang === "en" ? t.english : t.arabic}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 self-end text-sm">
            <input type="checkbox" className="h-4 w-4" checked={draft.isFallback} onChange={(event) => setDraft({ ...draft, isFallback: event.target.checked })} />
            {m.fallback}
          </label>
          <fieldset className="sm:col-span-2">
            <legend className={labelClass}>{m.areas}</legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {areaNames.map((area) => (
                <button
                  key={area}
                  type="button"
                  aria-pressed={draft.areas.includes(area)}
                  onClick={() => setDraft({ ...draft, areas: toggle(draft.areas, area) })}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[12.5px]",
                    draft.areas.includes(area) ? "border-text bg-surface-sunken font-medium" : "border-border text-text-muted hover:text-text",
                  )}
                >
                  {area}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[12px] text-text-muted">{m.areasHint}</p>
          </fieldset>
          <fieldset className="sm:col-span-2">
            <legend className={labelClass}>{m.specialities}</legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {SPECIALITY_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={draft.specialities.includes(tag)}
                  onClick={() => setDraft({ ...draft, specialities: toggle(draft.specialities, tag) })}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[12.5px]",
                    draft.specialities.includes(tag) ? "border-text bg-surface-sunken font-medium" : "border-border text-text-muted hover:text-text",
                  )}
                >
                  {m.specialityLabels[tag]}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[12px] text-text-muted">{m.specialitiesHint}</p>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button type="submit" className={btnPrimary} disabled={busy !== null || !draft.name.trim() || !draft.phone.trim()}>
              {busy === "add" ? m.adding : m.add}
            </button>
            {agentError ? (
              <p role="alert" className="text-[13px] text-danger">
                {describe(agentError)}
              </p>
            ) : null}
          </div>
        </form>
      </section>

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="invite-title">
        <h2 id="invite-title" className="text-[15px] font-semibold">{m.inviteTitle}</h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{m.inviteHint}</p>
        <form onSubmit={(event) => void inviteLogin(event)} className="mt-4 grid gap-3 sm:grid-cols-2" noValidate>
          <label className={labelClass}>
            {m.inviteEmail}
            <input
              className={cn(inputClass, "mt-1.5")}
              type="email"
              autoComplete="email"
              required
              maxLength={200}
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
            />
          </label>
          <label className={labelClass}>
            {m.invitePhone}
            <input
              className={cn(inputClass, "mt-1.5 font-mono")}
              dir="ltr"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={24}
              placeholder="+971501234567"
              value={invitePhone}
              onChange={(event) => setInvitePhone(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button type="submit" className={btnPrimary} disabled={busy !== null || !inviteEmail.trim()}>
              {busy === "invite" ? m.inviteSending : m.inviteSend}
            </button>
            {inviteNotice ? <p role="status" className="text-[13px] text-text-muted">{inviteNotice}</p> : null}
          </div>
        </form>
      </section>

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="csv-title">
        <h2 id="csv-title" className="text-[15px] font-semibold">
          {m.csvTitle}
        </h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{m.csvHint}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className={cn(btnSecondary, "cursor-pointer")}>
            {m.csvPick}
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => void checkFile(event.target.files?.[0] ?? null)} />
          </label>
          <a href={templateHref} download="sabbaq-agents.csv" className="text-[13px] underline underline-offset-2">
            {m.csvTemplate}
          </a>
          <span className="text-[12px] text-text-muted">{m.csvCheck}</span>
        </div>
        {csv ? (
          <div className="mt-3 rounded-md border border-border bg-bg p-3 text-sm">
            <p className="font-medium">{fill(m.csvPlan, { create: csv.plan.toCreate.length, update: csv.plan.toUpdate.length })}</p>
            {csv.plan.errors.length ? (
              <ul className="mt-2 flex max-h-48 flex-col gap-1 overflow-auto text-[13px] text-danger">
                {csv.plan.errors.map((row, index) => (
                  <li key={`${row.row}-${row.field}-${index}`}>{fill(m.csvRow, { row: row.row, field: row.field, message: csvErrorText(t.onboarding.csvErrors, row) })}</li>
                ))}
              </ul>
            ) : null}
            {csv.plan.overLimit ? (
              <p className="mt-2 text-[13px] text-danger">{fill(m.csvOverLimit, { count: csv.plan.activeAfter ?? 0, limit: csv.plan.limit ?? 5 })}</p>
            ) : null}
            <button type="button" className={cn(btnPrimary, "mt-3")} disabled={!csv.plan.valid || csv.plan.overLimit || busy !== null} onClick={() => void applyFile()}>
              {m.csvApply}
            </button>
          </div>
        ) : null}
        {csvNote ? <p className="mt-2 text-[13px]">{csvNote}</p> : null}
      </section>

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="people-title">
        <h2 id="people-title" className="text-[15px] font-semibold">
          {m.people}
        </h2>
        <p className="mt-0.5 text-[13px] text-text-muted">{m.peopleHint}</p>
        {people ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>
              {m.managerName}
              <input className={cn(inputClass, "mt-1.5")} maxLength={80} value={people.managerName} onChange={(event) => setPeople({ ...people, managerName: event.target.value })} />
            </label>
            <label className={labelClass}>
              {m.managerPhone}
              <input
                className={cn(inputClass, "mt-1.5 font-mono")}
                dir="ltr"
                type="tel"
                inputMode="tel"
                maxLength={24}
                placeholder="+971 50 123 4567"
                aria-invalid={peopleField === "managerPhone"}
                value={people.managerPhone}
                onChange={(event) => setPeople({ ...people, managerPhone: event.target.value })}
              />
              {peopleField === "managerPhone" && peopleError ? <span className="mt-1 block text-[13px] font-normal text-danger">{describe(peopleError)}</span> : null}
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" className="h-4 w-4" checked={people.approverSame} onChange={(event) => setPeople({ ...people, approverSame: event.target.checked })} />
              {m.approverSame}
            </label>
            {people.approverSame ? null : (
              <>
                <label className={labelClass}>
                  {m.approverName}
                  <input className={cn(inputClass, "mt-1.5")} maxLength={80} value={people.approverName} onChange={(event) => setPeople({ ...people, approverName: event.target.value })} />
                </label>
                <label className={labelClass}>
                  {m.approverPhone}
                  <input
                    className={cn(inputClass, "mt-1.5 font-mono")}
                    dir="ltr"
                    type="tel"
                    inputMode="tel"
                    maxLength={24}
                    placeholder="+971 50 123 4567"
                    aria-invalid={peopleField === "approverPhone"}
                    value={people.approverPhone}
                    onChange={(event) => setPeople({ ...people, approverPhone: event.target.value })}
                  />
                  {peopleField === "approverPhone" && peopleError ? <span className="mt-1 block text-[13px] font-normal text-danger">{describe(peopleError)}</span> : null}
                </label>
              </>
            )}
            <label className={labelClass}>
              {m.sla}
              <input
                className={cn(inputClass, "mt-1.5 max-w-32")}
                dir="ltr"
                inputMode="decimal"
                value={people.sla}
                aria-invalid={peopleField === "sla"}
                onChange={(event) => setPeople({ ...people, sla: event.target.value })}
              />
              <span className="mt-1 block text-[12px] font-normal text-text-muted">{m.slaHint}</span>
              {peopleField === "sla" ? <span className="mt-1 block text-[13px] font-normal text-danger">{m.invalidSla}</span> : null}
            </label>
          </div>
        ) : (
          <div className="mt-3 h-24 animate-pulse rounded-md bg-surface-sunken" aria-busy="true" />
        )}
        {peopleError && !(people && (peopleField === "managerPhone" || (peopleField === "approverPhone" && !people.approverSame) || peopleField === "sla")) ? (
          <p role="alert" className="mt-2 text-[13px] text-danger">
            {describe(peopleError)}
          </p>
        ) : null}
      </section>
    </div>
  );
});
