"use client";

import { useEffect, useRef, useState } from "react";
import formCopy from "../../../../content/site/form.copy.json";
import { track, demoRequestSubmittedParams } from "@/lib/analytics";
import type { Locale } from "@/lib/config";
import { site } from "@/lib/config";
import { slot } from "@/lib/deck";
import { buildPayload, demoRequestAccepted, readUtm, teamSizeFromAgents } from "@/lib/form";

export function BookForm({
  locale,
  pagePath,
}: {
  locale: Locale;
  pagePath: string;
}) {
  const copy = formCopy[locale];
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const startedAt = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (startedAt.current) startedAt.current.value = String(Date.now());
  }, []);

  if (done) {
    return (
      <p className="form-success" role="status">
        {slot(locale, "home.s14.success")}
      </p>
    );
  }

  return (
    <form
      className="demo-form"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const name = String(data.get("name") ?? "").trim();
        const brokerage = String(data.get("brokerage") ?? "").trim();
        const phone = String(data.get("phone") ?? "").trim();
        const honeypot = String(data.get("website") ?? "");
        const leads = String(data.get("leads") ?? "").trim();
        if (name.length < 2 || brokerage.length < 2 || phone.length < 8) {
          setError(`${copy.e_name} ${copy.help_phone}`);
          return;
        }
        const start = Number(data.get("startedAt"));
        if (!site.apiUrl || !Number.isFinite(start) || start <= 0) {
          setError(`${copy.err_h} ${copy.err_p_nowa}`);
          return;
        }
        const teamSize = teamSizeFromAgents(String(data.get("agents") ?? ""));
        const utm = readUtm(window.location.search);
        const body = buildPayload({
          name,
          brokerage,
          phoneE164: phone,
          teamSize,
          leadVolume: leads || undefined,
          locale,
          honeypot,
          startedAt: start,
          pagePath,
          utm,
        });
        setPending(true);
        setError("");
        void fetch(`${site.apiUrl}/v1/public/demo-request`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
          .then(async (response) => {
            if (demoRequestAccepted(response.status)) {
              const params = demoRequestSubmittedParams({ status: response.status, locale, agents: teamSize, utm });
              if (params) track("demo_request_submitted", params);
              setDone(true);
            } else {
              setError(`${copy.err_h} ${copy.err_p_nowa}`);
            }
          })
          .catch(() => setError(`${copy.err_h} ${copy.err_p_nowa}`))
          .finally(() => setPending(false));
      }}
    >
      <input ref={startedAt} type="hidden" name="startedAt" defaultValue="" />
      <label className="hp">
        Website
        <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </label>
      <label>
        {copy.l_name}
        <input name="name" autoComplete="name" required maxLength={80} />
      </label>
      <label>
        {copy.l_brok}
        <input name="brokerage" autoComplete="organization" required maxLength={120} />
      </label>
      <label>
        {copy.l_phone}
        <input name="phone" autoComplete="tel" inputMode="tel" required placeholder={copy.ph_phone} />
        <span className="field-help">{copy.help_phone}</span>
      </label>
      <label>
        {copy.l_team}
        <input name="agents" inputMode="numeric" required />
      </label>
      <label>
        {copy.l_leads} <span className="field-help">{copy.opt}</span>
        <input name="leads" />
      </label>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button className="btn btn-forest" type="submit" disabled={pending}>
        {pending ? copy.sending : copy.submit}
      </button>
    </form>
  );
}
