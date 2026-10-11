"use client";

import { useEffect, useState } from "react";
import { AppLink } from "./AppLink";
import formCopy from "@/content/form.copy.json";
import { site } from "@/lib/config";
import type { Locale } from "@/lib/config";
import { TEAM_SIZES, demoRequestAccepted, type TeamSize } from "@/lib/form";

/** Matches the API demo-request time trap. A real lead is created only after this. */
export const BOOK_MIN_FILL_MS = 3_000;

function teamSizeOf(raw: string): TeamSize {
  if (TEAM_SIZES.includes(raw as TeamSize)) return raw as TeamSize;
  const agents = Number(raw);
  if (agents > 75) return "76+";
  if (agents > 30) return "31-75";
  if (agents > 10) return "11-30";
  return "1-10";
}

export function BookForm({
  locale,
  fields,
  submit,
  success,
  phoneHelp,
  consentHref,
  consentLabel,
  apiUrl = site.apiUrl,
}: {
  locale: Locale;
  fields: { name: string; label: string; help?: string }[];
  submit: string;
  success: string;
  phoneHelp: string;
  consentHref?: string;
  consentLabel?: string;
  apiUrl?: string | null;
}) {
  const [done, setDone] = useState(false);
  const [fieldError, setFieldError] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [startedAt, setStartedAt] = useState("");
  const [agents, setAgents] = useState("");
  const copy = formCopy[locale];
  const teamLabels = copy.team;
  const failure = `${copy.err_h} ${copy.err_p_nowa}`;
  const chosen = agents ? teamSizeOf(agents) : "";

  useEffect(() => {
    setStartedAt(String(Date.now()));
  }, []);

  if (done) return <p className="lede" role="status">{success}</p>;
  return (
    <form
      className="form-card book-form"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const name = String(data.get("name") ?? "").trim();
        const brokerage = String(data.get("brokerage") ?? "").trim();
        const phone = String(data.get("phone") ?? "").trim();
        if (name.length < 2 || brokerage.length < 2 || phone.length < 8) {
          setFieldError(true);
          setSendError(false);
          return;
        }
        setFieldError(false);
        const start = Number(data.get("startedAt"));
        if (!apiUrl || !Number.isFinite(start) || start <= 0) {
          setSendError(true);
          return;
        }
        const teamSize = teamSizeOf(String(data.get("agents") ?? ""));
        setSendError(false);
        void fetch(`${apiUrl}/v1/public/demo-request`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name,
            brokerage,
            whatsapp: phone,
            phone,
            agents: teamSize,
            teamSize,
            locale,
            honeypot: "",
            website: "",
            startedAt: start,
            elapsedMs: Math.max(0, Date.now() - start),
            pagePath: `/${locale}/book`,
          }),
        })
          .then(async (response) => {
            const payload = await response.json().catch(() => null);
            if (demoRequestAccepted(response.status, payload)) setDone(true);
            else setSendError(true);
          })
          .catch(() => setSendError(true));
      }}
    >
      <input type="hidden" name="startedAt" value={startedAt} />
      <input type="hidden" name="agents" value={agents} />
      {fields.map((field) => {
        if (field.name === "agents") {
          return (
            <fieldset className="fld" key={field.name}>
              <legend>{field.label}</legend>
              <div className="seg" role="radiogroup" aria-label={field.label}>
                {TEAM_SIZES.map((value, index) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name="teamChip"
                      value={value}
                      checked={chosen === value}
                      onChange={() => setAgents(value)}
                    />
                    <span>{teamLabels[index]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        }
        return (
          <div className="fld" key={field.name}>
            <label htmlFor={`book-${field.name}`}>{field.label}</label>
            <input className="inp" id={`book-${field.name}`} name={field.name} required={field.name !== "leads"} />
            {field.name === "phone" ? <p className="help">{phoneHelp}</p> : null}
          </div>
        );
      })}
      {fieldError ? <p className="fine" role="alert">{phoneHelp}</p> : null}
      {sendError ? <p className="fine" role="alert">{failure}</p> : null}
      <button className="btn btn-primary" type="submit">
        {submit}
      </button>
      {consentHref && consentLabel ? (
        <p className="privacy">
          <AppLink href={consentHref}>{consentLabel}</AppLink>
        </p>
      ) : null}
    </form>
  );
}
