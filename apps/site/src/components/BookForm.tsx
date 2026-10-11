"use client";

import { useEffect, useState } from "react";
import formCopy from "@/content/form.copy.json";
import { site } from "@/lib/config";
import type { Locale } from "@/lib/config";
import { demoRequestAccepted } from "@/lib/form";

/** Matches the API demo-request time trap. A real lead is created only after this. */
export const BOOK_MIN_FILL_MS = 3_000;

export function BookForm({
  locale,
  fields,
  submit,
  success,
  phoneHelp,
  apiUrl = site.apiUrl,
}: {
  locale: Locale;
  fields: { name: string; label: string; help?: string }[];
  submit: string;
  success: string;
  phoneHelp: string;
  apiUrl?: string | null;
}) {
  const [done, setDone] = useState(false);
  const [fieldError, setFieldError] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [startedAt, setStartedAt] = useState("");
  const copy = formCopy[locale];
  const failure = `${copy.err_h} ${copy.err_p_nowa}`;

  useEffect(() => {
    setStartedAt(String(Date.now()));
  }, []);

  if (done) return <p className="lede" role="status">{success}</p>;
  return (
    <form
      className="card"
      style={{ display: "grid", gap: 12, marginTop: 20 }}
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
        const agents = Number(String(data.get("agents") ?? ""));
        const teamSize = agents > 75 ? "76+" : agents > 30 ? "31-75" : agents > 10 ? "11-30" : "1-10";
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
      {fields.map((field) => (
        <label key={field.name}>
          {field.label}
          <input name={field.name} required={field.name !== "leads"} style={{ display: "block", width: "100%", marginTop: 6, height: 44, borderRadius: 12, border: "1px solid var(--sb-c-line-strong)", paddingInline: 12, background: "transparent", color: "inherit" }} />
          {field.name === "phone" ? <span className="fine">{phoneHelp}</span> : null}
        </label>
      ))}
      {fieldError ? <p className="fine" role="alert">{phoneHelp}</p> : null}
      {sendError ? <p className="fine" role="alert">{failure}</p> : null}
      <button className="btn btn-primary" type="submit">
        {submit}
      </button>
    </form>
  );
}
