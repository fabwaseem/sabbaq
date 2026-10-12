"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert, Arrow, Check, Chevron, WhatsApp } from "../Icons";
import { Rich } from "../content/Rich";
import {
  TEAM_SIZES,
  buildPayload,
  clean,
  demoRequestAccepted,
  demoRequestSaved,
  escapeText,
  fill,
  firstName,
  readUtm,
  validateBrokerage,
  validateLeads,
  validateName,
  validateTeam,
  type ErrorCode,
  type FieldName,
  type LeadVolume,
  type TeamSize,
} from "@/lib/form";
import { demoRequestSubmittedParams, track } from "@/lib/analytics";
import { parseAePhone } from "@/lib/phone";
import { waLink } from "@/lib/wa";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

type Values = { name: string; brokerage: string; phone: string; team: string; leads: string; website: string };
type Errors = Partial<Record<FieldName, string>>;

const ORDER: FieldName[] = ["name", "brokerage", "phone", "team", "leads"];
const FIELD_ID: Record<FieldName, string> = {
  name: "rq-name",
  brokerage: "rq-brokerage",
  phone: "rq-phone",
  team: "rq-team",
  leads: "rq-leads",
};

function message(form: Dict, code: ErrorCode): string {
  return text(form[code]);
}

export function DemoRequestForm({
  locale,
  form,
  apiUrl,
  whatsappNumber,
  privacyHref,
  pagePath,
}: {
  locale: Locale;
  form: Dict;
  apiUrl: string | null;
  whatsappNumber: string | null;
  privacyHref: string;
  /** Where the request was started. Home stays on `/${locale}`; /book passes its own path. */
  pagePath?: string;
}) {
  const [values, setValues] = useState<Values>({ name: "", brokerage: "", phone: "", team: "", leads: "", website: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [summary, setSummary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<null | "send" | "rate" | "offline">(null);
  const [done, setDone] = useState<null | { name: string; phone: string }>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const startedAt = useRef(0);
  const [startedValue, setStartedValue] = useState("");
  const summaryRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const touched = useRef<Partial<Record<FieldName, boolean>>>({});
  const formStarted = useRef(false);

  useEffect(() => {
    startedAt.current = Date.now();
    setStartedValue(String(startedAt.current));
    const node = cardRef.current;
    if (!node) return;
    if (!document.documentElement.hasAttribute("data-motion")) {
      node.classList.add("is-in");
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          node.classList.add("is-in");
          io.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    io.observe(node);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (summary) summaryRef.current?.focus();
  }, [summary]);

  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  const teamLabels = form.team as string[];
  const leadOptions = form.leads as [string, string][];

  async function codes(next: Values): Promise<Partial<Record<FieldName, ErrorCode>>> {
    const out: Partial<Record<FieldName, ErrorCode>> = {};
    const name = validateName(next.name);
    const brokerage = validateBrokerage(next.brokerage);
    const team = validateTeam(next.team);
    const leads = validateLeads(next.leads);
    if (name) out.name = name;
    if (brokerage) out.brokerage = brokerage;
    if (!clean(next.phone)) out.phone = "e_phone";
    else if (!(await parseAePhone(next.phone))) out.phone = "e_phone_bad";
    if (team) out.team = team;
    if (leads) out.leads = leads;
    return out;
  }

  function apply(codesMap: Partial<Record<FieldName, ErrorCode>>) {
    const next: Errors = {};
    for (const field of ORDER) {
      const code = codesMap[field];
      if (code) next[field] = message(form, code);
    }
    setErrors(next);
    return next;
  }

  async function onBlur(field: FieldName) {
    touched.current[field] = true;
    const map = await codes(values);
    setErrors((prev) => ({ ...prev, [field]: map[field] ? message(form, map[field]!) : undefined }));
  }

  function patch(field: keyof Values, value: string) {
    if (field !== "website" && !formStarted.current) {
      formStarted.current = true;
      track("demo_form_started", { locale });
    }
    const next = { ...values, [field]: value };
    setValues(next);
    if (field !== "website" && touched.current[field as FieldName]) {
      void codes(next).then((map) => {
        const name = field as FieldName;
        setErrors((prev) => ({ ...prev, [name]: map[name] ? message(form, map[name]!) : undefined }));
      });
    }
  }

  function prefill() {
    const teamLabel = teamLabels[TEAM_SIZES.indexOf(values.team as TeamSize)] ?? values.team;
    return fill(text(form.wa_prefill), {
      name: clean(values.name),
      brokerage: clean(values.brokerage),
      team: teamLabel,
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const startedFromDom = Number(event.currentTarget.elements.namedItem("startedAt") instanceof HTMLInputElement ? (event.currentTarget.elements.namedItem("startedAt") as HTMLInputElement).value : "");
    if (busy) return;
    const map = await codes(values);
    const next = apply(map);
    if (Object.values(next).some(Boolean)) {
      setSummary(true);
      setBanner(null);
      return;
    }
    setSummary(false);
    if (!apiUrl) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setBanner("offline");
      return;
    }
    setBusy(true);
    setBanner(null);
    const phone = await parseAePhone(values.phone);
    if (!phone) {
      setBusy(false);
      return;
    }
    const body = buildPayload({
      name: clean(values.name),
      brokerage: clean(values.brokerage),
      phoneE164: phone.e164,
      teamSize: values.team as TeamSize,
      leadVolume: values.leads ? (values.leads as LeadVolume) : undefined,
      locale,
      honeypot: values.website,
      startedAt: startedFromDom || startedAt.current || Date.now(),
      pagePath: pagePath ?? `/${locale}`,
      utm: readUtm(window.location.search),
    });
    try {
      const response = await fetch(`${apiUrl}/v1/public/demo-request`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => null);
      if (response.status === 429) {
        setBanner("rate");
        return;
      }
      if (response.status === 400 && payload && typeof payload === "object" && payload.errors) {
        const server: Partial<Record<FieldName, ErrorCode>> = {};
        const errorsIn = payload.errors as Record<string, string>;
        if (errorsIn.name) server.name = errorsIn.name === "too_long" ? "e_long" : errorsIn.name === "invalid" ? "e_name_short" : "e_name";
        if (errorsIn.brokerage) server.brokerage = errorsIn.brokerage === "too_long" ? "e_long" : errorsIn.brokerage === "invalid" ? "e_name_short" : "e_brok";
        if (errorsIn.phone || errorsIn.whatsapp) {
          const reason = errorsIn.phone || errorsIn.whatsapp;
          server.phone = reason === "invalid" ? "e_phone_bad" : "e_phone";
        }
        if (errorsIn.teamSize || errorsIn.agents) server.team = "e_team";
        if (errorsIn.leadVolume) server.leads = "e_long";
        apply(server);
        setSummary(true);
        return;
      }
      if (demoRequestAccepted(response.status, payload)) {
        if (demoRequestSaved(response.status, payload)) {
          const params = demoRequestSubmittedParams({
            status: response.status,
            locale,
            agents: values.team,
            utm: readUtm(window.location.search),
          });
          if (params) track("demo_request_submitted", params);
        }
        setDone({ name: escapeText(firstName(values.name)), phone: escapeText(phone.international) });
        return;
      }
      setBanner("send");
    } catch (error) {
      setBanner(error instanceof TypeError ? "offline" : "send");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const ok = fill(text(form.ok_p), { name: done.name, phone: done.phone });
    const fallback = waLink(whatsappNumber, prefill());
    return (
      <div className="form-card is-in" id="request">
        <div className="done" role="status" aria-live="polite">
          <div className="okc">
            <Check />
          </div>
          <h3 id="rq-done" tabIndex={-1} ref={doneRef}>
            {text(form.ok_h)}
          </h3>
          <p>
            <Rich html={ok} />
          </p>
          {fallback ? (
            <>
              <div className="rule" />
              <a className="btn btn-light" href={fallback} onClick={() => track("cta_whatsapp", { section: "form", locale })}>
                <WhatsApp />
                {text(form.ok_cta)}
              </a>
            </>
          ) : null}
        </div>
      </div>
    );
  }

  const privacy = text(form.privacy).replace(/href="[^"]*"/, `href="${privacyHref}"`);
  const fallback = banner === "offline" ? null : waLink(whatsappNumber, prefill());
  const bannerTitle = banner === "rate" ? text(form.rate_h) : banner === "offline" ? text(form.off_h) : text(form.err_h);
  const bannerBody =
    banner === "rate" ? text(form.rate_p) : banner === "offline" ? text(form.off_p) : whatsappNumber ? text(form.err_p) : text(form.err_p_nowa);

  return (
    <div className="form-card reveal-pending" id="request" ref={cardRef}>
      <h3 className="fc-h" id="rq-h">
        <Rich html={text(form.card_h)} />
      </h3>
      <p className="fc-sub">{text(form.card_sub)}</p>
      <form noValidate aria-labelledby="rq-h" onSubmit={onSubmit}>
        <input type="hidden" name="startedAt" value={startedValue} />
        {summary ? (
          <div className="summary" role="alert" tabIndex={-1} ref={summaryRef}>
            <Alert />
            <div>
              <b>{text(form.sum_h)}</b>
              <ul>
                {ORDER.filter((field) => errors[field]).map((field) => (
                  <li key={field}>
                    <a
                      href={`#${FIELD_ID[field]}`}
                      onClick={(event) => {
                        event.preventDefault();
                        document.getElementById(field === "team" ? "rq-team" : FIELD_ID[field])?.focus();
                      }}
                    >
                      <Rich html={errors[field] ?? ""} />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
        <div className="fld">
          <label htmlFor="rq-name">{text(form.l_name)}</label>
          <input
            className="inp"
            id="rq-name"
            name="name"
            autoComplete="name"
            maxLength={80}
            value={values.name}
            readOnly={busy}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "rq-name-err" : undefined}
            onBlur={() => void onBlur("name")}
            onChange={(event) => patch("name", event.target.value)}
          />
          {errors.name ? (
            <p className="err" id="rq-name-err">
              <Alert />
              <span>{errors.name}</span>
            </p>
          ) : null}
        </div>
        <div className="fld">
          <label htmlFor="rq-brokerage">{text(form.l_brok)}</label>
          <input
            className="inp"
            id="rq-brokerage"
            name="brokerage"
            autoComplete="organization"
            maxLength={120}
            value={values.brokerage}
            readOnly={busy}
            aria-invalid={errors.brokerage ? true : undefined}
            aria-describedby={errors.brokerage ? "rq-brokerage-err" : undefined}
            onBlur={() => void onBlur("brokerage")}
            onChange={(event) => patch("brokerage", event.target.value)}
          />
          {errors.brokerage ? (
            <p className="err" id="rq-brokerage-err">
              <Alert />
              <span>{errors.brokerage}</span>
            </p>
          ) : null}
        </div>
        <div className="fld">
          <label htmlFor="rq-phone">{text(form.l_phone)}</label>
          <input
            className="inp"
            id="rq-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            placeholder={text(form.ph_phone)}
            required
            maxLength={20}
            value={values.phone}
            readOnly={busy}
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={errors.phone ? "rq-phone-help rq-phone-err" : "rq-phone-help"}
            onBlur={() => void onBlur("phone")}
            onChange={(event) => patch("phone", event.target.value)}
          />
          <p className="help" id="rq-phone-help">
            {text(form.help_phone)}
          </p>
          {errors.phone ? (
            <p className="err" id="rq-phone-err">
              <Alert />
              <span>
                <Rich html={errors.phone} />
              </span>
            </p>
          ) : null}
        </div>
        <fieldset className="fld" id="rq-team" tabIndex={-1}>
          <legend>{text(form.l_team)}</legend>
          <div className="seg" role="radiogroup" aria-invalid={errors.team ? true : undefined} aria-describedby={errors.team ? "rq-team-err" : undefined}>
            {TEAM_SIZES.map((value, index) => (
              <label key={value}>
                <input
                  type="radio"
                  name="teamSize"
                  value={value}
                  required
                  checked={values.team === value}
                  disabled={busy}
                  onBlur={() => void onBlur("team")}
                  onChange={() => patch("team", value)}
                />
                <span>{teamLabels[index]}</span>
              </label>
            ))}
          </div>
          {errors.team ? (
            <p className="err" id="rq-team-err">
              <Alert />
              <span>{errors.team}</span>
            </p>
          ) : null}
        </fieldset>
        <div className="fld">
          <label htmlFor="rq-leads">
            {text(form.l_leads)} <span className="opt">{text(form.opt)}</span>
          </label>
          <div className="sel">
            <select
              className={`inp${values.leads ? "" : " empty"}`}
              id="rq-leads"
              name="leadVolume"
              value={values.leads}
              disabled={busy}
              aria-invalid={errors.leads ? true : undefined}
              onBlur={() => void onBlur("leads")}
              onChange={(event) => patch("leads", event.target.value)}
            >
              {leadOptions.map(([value, label]) => (
                <option key={label} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <Chevron />
          </div>
          {errors.leads ? (
            <p className="err" id="rq-leads-err">
              <Alert />
              <span>{errors.leads}</span>
            </p>
          ) : null}
        </div>
        <div className="hp" aria-hidden="true">
          <label>
            Website
            <input name="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={(event) => patch("website", event.target.value)} />
          </label>
        </div>
        {banner ? (
          <div className="banner" role="alert">
            <Alert />
            <div>
              <b>{bannerTitle}</b>
              <p>{bannerBody}</p>
              {fallback && banner !== "offline" ? (
                <div className="acts">
                  <a className="btn btn-light" href={fallback} onClick={() => track("cta_whatsapp", { section: "form", locale })}>
                    <WhatsApp />
                    {text(form.wa_fb)}
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
        <button
          className="btn btn-primary"
          type="submit"
          disabled={busy}
          aria-busy={busy || undefined}
          data-busy={busy ? "" : undefined}
          aria-disabled={!apiUrl && !busy ? true : undefined}
        >
          {busy ? <span className="spin" aria-hidden="true" /> : null}
          {busy ? text(form.sending) : text(form.submit)}
          {busy ? null : (
            <span className="ic-nest">
              <Arrow />
            </span>
          )}
        </button>
        <p className="privacy">
          <Rich html={privacy} />
        </p>
      </form>
    </div>
  );
}
