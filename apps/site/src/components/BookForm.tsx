"use client";

import { useState } from "react";
import { site } from "@/lib/config";
import type { Locale } from "@/lib/config";

export function BookForm({
  locale,
  fields,
  submit,
  success,
  phoneHelp,
}: {
  locale: Locale;
  fields: { name: string; label: string; help?: string }[];
  submit: string;
  success: string;
  phoneHelp: string;
}) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState(false);
  if (done) return <p className="lede">{success}</p>;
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
          setError(true);
          return;
        }
        setError(false);
        const api = site.apiUrl;
        if (!api) {
          setDone(true);
          return;
        }
        const agents = Number(String(data.get("agents") ?? ""));
        const teamSize = agents > 75 ? "76+" : agents > 30 ? "31-75" : agents > 10 ? "11-30" : "1-10";
        void fetch(`${api}/v1/public/demo-request`, {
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
            startedAt: Date.now(),
            elapsedMs: 2000,
            pagePath: `/${locale}/book`,
          }),
        })
          .then((response) => {
            if (response.ok) setDone(true);
            else setError(true);
          })
          .catch(() => setError(true));
      }}
    >
      {fields.map((field) => (
        <label key={field.name}>
          {field.label}
          <input name={field.name} required={field.name !== "leads"} style={{ display: "block", width: "100%", marginTop: 6, height: 44, borderRadius: 12, border: "1px solid var(--sb-c-line-strong)", paddingInline: 12, background: "transparent", color: "inherit" }} />
          {field.name === "phone" ? <span className="fine">{phoneHelp}</span> : null}
        </label>
      ))}
      {error ? <p className="fine">{phoneHelp}</p> : null}
      <button className="btn btn-primary" type="submit">
        {submit}
      </button>
    </form>
  );
}
