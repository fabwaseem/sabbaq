"use client";

import { useEffect, useState } from "react";
import { deskSend, usePoll } from "@/lib/use-poll";
import type { Agent, Listing, Settings } from "@/lib/types";
import { DEFAULT_QUESTION_STEPS, canPerform, type FaqEntry, type QuestionStep, type ReportRecipient } from "@sabbaq/core";
import { copy, weeklyReportNote } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useEmbeddedSignup, type EmbeddedSignupConfig, type SignupMode } from "@/lib/use-embedded-signup";
import { fill, whatsappReady } from "@/lib/onboarding";
import { TemplateStatusList, WhatsAppTestSend } from "../onboarding/onboarding-whatsapp";
import { deskJson } from "../onboarding/onboarding-request";
import { CrmWebhookPanel } from "./crm-webhook-panel";
import { useProductMode } from "../product-mode";
import { usePrefs } from "../preferences";
import { btnDanger, btnPrimary, btnSecondary, inputClass, labelClass } from "../ui";

const AREAS = ["JVC", "Dubai Marina", "Downtown", "Business Bay", "Dubai Hills"];

interface ListingPreview {
  csv?: string;
  valid: boolean;
  errors: Array<{ row: number; field: string; message: string }>;
  toCreate: string[];
  toUpdate: string[];
  toDeactivate: string[];
}

interface ConnectionStatus {
  connected: boolean;
  phoneNumberId?: string | null;
  label?: string | null;
  isPrimary?: boolean;
  displayNumber: string | null;
  verifiedName: string | null;
  wabaId: string | null;
  tokenStatus: "missing" | "ok" | "expiring" | "expired" | "invalid";
  systemUserTokenLast4?: string | null;
  daysLeft: number | null;
  tokenExpiresAt: string | null;
  source: string | null;
}

interface WorkspaceConnections extends ConnectionStatus {
  numbers?: ConnectionStatus[];
  numberLimit?: number;
}

function WhatsAppConnect({ onNotice, allowConnect = true }: { onNotice: (text: string) => void; allowConnect?: boolean }) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const configPoll = usePoll<EmbeddedSignupConfig>("/api/desk/whatsapp/signup", 15000);
  const connectionPoll = usePoll<WorkspaceConnections>("/api/desk/whatsapp/connection", 8000);
  const { sdkReady, launching, launch } = useEmbeddedSignup(configPoll.data ?? undefined);
  const [latest, setLatest] = useState<WorkspaceConnections | null>(null);
  const connection = latest ?? connectionPoll.data;
  const numbers = connection?.numbers ?? (connection?.connected ? [connection] : []);
  const roomForAnother = numbers.length > 0 && numbers.length < (connection?.numberLimit ?? 1);
  const warn = connection?.tokenStatus === "expiring" || connection?.tokenStatus === "expired" || connection?.tokenStatus === "invalid";
  const [systemToken, setSystemToken] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const templatePoll = usePoll<Array<{ name: string; language: string; status: string; error?: string | null }>>(
    connection?.connected ? "/api/desk/whatsapp/templates" : null,
    15000,
  );
  const [templateOverride, setTemplateOverride] = useState<Array<{ name: string; language: string; status: string; error?: string | null }> | null>(null);

  useEffect(() => {
    setLatest(null);
  }, [connectionPoll.data]);

  useEffect(() => {
    setTemplateOverride(null);
  }, [templatePoll.data]);

  const templateRows = templateOverride ?? templatePoll.data ?? [];

  async function disconnectNumber(number: ConnectionStatus) {
    if (!number.phoneNumberId || removing) return;
    const name = number.label || number.displayNumber || number.phoneNumberId;
    if (!window.confirm(`Disconnect ${name}? Leads who write to it will no longer reach the assistant.`)) return;
    setRemoving(number.phoneNumberId);
    const result = await deskJson<WorkspaceConnections>(
      `/api/desk/whatsapp/disconnect?phoneNumberId=${encodeURIComponent(number.phoneNumberId)}`,
      "POST",
    );
    setRemoving(null);
    if (!result.ok) {
      onNotice(t.onboarding.errors[result.error.code]);
      return;
    }
    setLatest(result.data);
    onNotice(`${name} disconnected.`);
  }

  async function connect(mode: SignupMode, label?: string) {
    let result;
    try {
      result = await launch(mode);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "WhatsApp signup failed");
      return;
    }
    if (!result) {
      onNotice(t.onboarding.whatsapp.cancelled);
      return;
    }
    const saved = await deskJson<WorkspaceConnections>("/api/desk/whatsapp/signup", "POST", label ? { ...result, label } : result);
    if (!saved.ok) {
      const detail = saved.error.detail ? ` ${fill(t.onboarding.whatsapp.metaSaid, { detail: saved.error.detail })}` : "";
      const message =
        saved.error.code === "plan_limit" && saved.error.field === "numbers"
          ? fill(t.onboarding.whatsapp.numberLimit, { limit: saved.error.limit ?? 1 })
          : t.onboarding.errors[saved.error.code];
      onNotice(`${message}${detail}`);
      return;
    }
    setLatest(saved.data);
    if (label) setNewLabel("");
    onNotice("WhatsApp connected. The token is stored encrypted.");
  }

  return (
    <div id="whatsapp" className="mt-4 flex scroll-mt-4 flex-col gap-2 rounded-lg border border-border bg-bg p-4">
      <h2 className="text-xl font-semibold">{t.connectTitle}</h2>
      <p className="text-sm text-text-muted">{t.connectHelp}</p>
      {configPoll.data && !configPoll.data.available ? <p className="text-sm" data-testid="whatsapp-ask-sabbaq">{t.signupMissing}</p> : null}
      {numbers.length ? (
        <ul className="flex flex-col gap-1.5">
          {numbers.map((number) => (
            <li key={number.phoneNumberId ?? "number"} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span dir="ltr">{number.displayNumber || "number"}</span>
              {number.label ? <span className="font-medium">{number.label}</span> : null}
              {number.verifiedName ? <span className="text-text-muted">{number.verifiedName}</span> : null}
              {number.daysLeft != null ? <span className="text-text-muted">{number.daysLeft}d</span> : null}
              {number.isPrimary && numbers.length > 1 ? (
                <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[12px] font-medium text-text-muted">Primary</span>
              ) : null}
              {number.tokenStatus === "invalid" || number.tokenStatus === "expired" ? (
                <span className="text-[12.5px] text-danger">Needs reconnecting</span>
              ) : null}
              {allowConnect && number.phoneNumberId ? (
                <button
                  type="button"
                  className="text-[12.5px] text-danger underline-offset-2 hover:underline disabled:opacity-50"
                  disabled={removing !== null}
                  onClick={() => void disconnectNumber(number)}
                >
                  {removing === number.phoneNumberId ? "Disconnecting…" : "Disconnect"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">{t.noNumber}</p>
      )}
      {warn ? (
        <p className="text-sm text-danger">
          {connection?.tokenStatus === "invalid"
            ? "Meta rejected this WhatsApp token. Paste a new system-user token or run Embedded Signup again."
            : connection?.tokenStatus === "expired"
            ? "The WhatsApp token has expired. Run Embedded Signup again for this brokerage. Meta does not refresh it."
            : `This token expires ${connection?.tokenExpiresAt ? new Date(connection.tokenExpiresAt).toLocaleDateString("en-GB") : "soon"}. Re-authorise before it lapses.`}
        </p>
      ) : null}
      {allowConnect && configPoll.data?.available ? (
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!configPoll.data?.available || !sdkReady || launching} onClick={() => void connect("coexistence")} className={cn(btnPrimary, "self-start")}>
          {launching ? t.openingMeta : connection?.connected ? t.reconnect : t.connect}
        </button>
        <button type="button" disabled={!configPoll.data?.available || !sdkReady || launching} onClick={() => void connect("new")} className={cn(btnSecondary, "self-start")}>
          Connect a new number
        </button>
      </div>
      ) : null}
      {allowConnect && roomForAnother && configPoll.data?.available ? (
        <form
          className="flex flex-wrap items-end gap-2 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (newLabel.trim()) void connect("coexistence", newLabel.trim());
          }}
        >
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Add another number · name</span>
            <input
              className={cn(inputClass, "max-w-xs")}
              maxLength={40}
              placeholder="Leasing"
              value={newLabel}
              onChange={(event) => setNewLabel(event.target.value)}
            />
          </label>
          <button type="submit" className={btnSecondary} disabled={!newLabel.trim() || !configPoll.data?.available || !sdkReady || launching}>
            Add, keeping the app
          </button>
          <button
            type="button"
            className={btnSecondary}
            disabled={!newLabel.trim() || !configPoll.data?.available || !sdkReady || launching}
            onClick={() => void connect("new", newLabel.trim())}
          >
            Add a new number
          </button>
        </form>
      ) : null}
      {allowConnect && connection?.connected ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void deskSend("/api/desk/whatsapp/system-token", "POST", { token: systemToken }).then((result) => {
              setSystemToken("");
              onNotice(`System-user token saved, ending ${result.systemUserTokenLast4}.`);
            });
          }}
        >
          <input
            className={cn(inputClass, "max-w-xs font-mono")}
            type="password"
            autoComplete="off"
            placeholder={connection.systemUserTokenLast4 ? `Token ••••${connection.systemUserTokenLast4}` : "System-user token"}
            value={systemToken}
            onChange={(event) => setSystemToken(event.target.value)}
          />
          <button type="submit" className={btnSecondary} disabled={systemToken.trim().length < 8}>
            Save token
          </button>
        </form>
      ) : null}
      {allowConnect && connection?.connected ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnSecondary} onClick={() => void deskSend("/api/desk/whatsapp/templates/sync", "POST").then((result: Array<{ name: string; language: string; status: string; error?: string | null }>) => {
              if (Array.isArray(result)) setTemplateOverride(result);
              onNotice("Template statuses synced.");
            })}>
              Sync template statuses
            </button>
            <button type="button" className={btnSecondary} onClick={() =>
                void deskSend("/api/desk/whatsapp/templates/submit", "POST")
                  .then((result: { templates?: Array<{ name: string; language: string; status: string; error?: string | null }>; failed?: { name: string; language: string }[] }) => {
                    if (Array.isArray(result?.templates)) setTemplateOverride(result.templates);
                    onNotice(
                      result?.failed?.length
                        ? `Submitted. Meta didn't accept: ${result.failed.map((row) => `${row.name} (${row.language})`).join(", ")}`
                        : "Default templates submitted and synced.",
                    );
                  })
                  .catch((error: unknown) => onNotice(error instanceof Error ? error.message : "Template submit failed"))
              }>
              Submit default templates
            </button>
          </div>
          <TemplateStatusList rows={templateRows} />
        </div>
      ) : null}
      {allowConnect && whatsappReady(connection) ? <WhatsAppTestSend t={t} phoneNumberId={connection?.phoneNumberId} /> : null}
    </div>
  );
}

interface InboundReview {
  id: string;
  subject: string;
  fromAddress: string;
  receivedAt: string;
  parseStatus: string;
  status: string;
  portal: string | null;
}

interface ForwardingConfirmation {
  id: string;
  receivedAt: string;
  requester: string | null;
  code: string | null;
  link: string | null;
}

/** Only Google's own settings links are shown as links. The API already filters, this is a second check. */
function googleLink(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:") return null;
    return host === "mail-settings.google.com" || host === "mail.google.com" || host === "isolated.mail.google.com" ? url.toString() : null;
  } catch {
    return null;
  }
}

function PortalEmailPanel({ notice }: { notice: (message: string) => void }) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const inbound = usePoll<{
    address: string | null;
    portalEmailEnabled: boolean;
    review: InboundReview[];
    forwardingConfirmations?: ForwardingConfirmation[];
  }>("/api/desk/inbound-email", 15000);
  const view = inbound.data;
  if (!view) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <p className="text-sm font-medium">Portal lead email</p>
      <p className="text-sm text-text-muted">{t.portalEmailHelp}</p>
      <p className="font-mono text-sm" dir="ltr">
        {view.address ?? "Generating an address…"}
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={view.portalEmailEnabled}
          onChange={(event) => {
            void deskSend("/api/desk/settings", "PUT", { portalEmailEnabled: event.target.checked })
              .then(() => {
                notice(event.target.checked ? "Portal email is on." : "Portal email is off.");
                inbound.reload();
              })
              .catch((error: unknown) => notice(error instanceof Error ? error.message : "Could not save"));
          }}
        />
        Accept portal emails
      </label>
      <button
        type="button"
        className={btnSecondary}
        onClick={() => {
          void deskSend("/api/desk/inbound-email/rotate", "POST")
            .then(() => {
              notice("Inbound address rotated. Update the portals.");
              inbound.reload();
            })
            .catch((error: unknown) => notice(error instanceof Error ? error.message : "Could not rotate"));
        }}
      >
        Rotate address
      </button>
      {view.forwardingConfirmations?.length ? (
        <div className="flex flex-col gap-2 rounded-md border border-border p-2" data-testid="forwarding-confirmations">
          <p className="text-sm font-medium">{t.forwardingConfirmTitle}</p>
          <p className="text-sm text-text-muted">{t.forwardingConfirmHelp}</p>
          <ul className="flex flex-col gap-2 text-sm">
            {view.forwardingConfirmations.map((row) => {
              const link = googleLink(row.link);
              return (
                <li key={row.id} className="flex flex-col gap-1">
                  {row.requester ? (
                    <span className="text-text-muted">
                      {t.forwardingConfirmFrom}: <span dir="ltr">{row.requester}</span>
                    </span>
                  ) : null}
                  {row.code ? (
                    <span>
                      {t.forwardingConfirmCode}: <span className="font-mono" dir="ltr">{row.code}</span>
                    </span>
                  ) : null}
                  {link ? (
                    <a className="underline" href={link} target="_blank" rel="noopener noreferrer">
                      {t.forwardingConfirmOpen}
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {view.review.length ? (
        <ul className="flex flex-col gap-1 text-sm text-text-muted">
          {view.review.map((row) => (
            <li key={row.id}>
              {row.parseStatus === "low_confidence" ? "Low confidence" : "Unparsed"} · {row.subject || "(no subject)"} · {row.fromAddress}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-muted">No unparsed portal emails.</p>
      )}
    </div>
  );
}

export function SettingsForm() {
  const { locale } = usePrefs();
  const product = useProductMode();
  const access = usePoll<{ superadmin?: boolean; role?: string }>(product ? "/api/desk/session" : null, 30000);
  const allowConnect = !product || (access.data ? canPerform(access.data, "whatsapp") : false);
  const t = copy(locale);
  const settingsPoll = usePoll<Settings>("/api/desk/settings", 5000);
  const agentsPoll = usePoll<Agent[]>("/api/desk/agents", 5000);
  const listingsPoll = usePoll<Listing[]>("/api/desk/listings", 8000);
  const [form, setForm] = useState<Settings | null>(null);
  const [notice, setNotice] = useState("");
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const [exportSecret, setExportSecret] = useState("");
  const [listingUrl, setListingUrl] = useState("");
  const [complaintText, setComplaintText] = useState<string | null>(null);
  const [vipBudget, setVipBudget] = useState<string | null>(null);
  const [steps, setSteps] = useState<QuestionStep[] | null>(null);
  const [faqs, setFaqs] = useState<FaqEntry[] | null>(null);
  const [faqDraft, setFaqDraft] = useState({ label: "", answerEn: "", answerAr: "", keywords: "" });
  const [greetingEn, setGreetingEn] = useState<string | null>(null);
  const [greetingAr, setGreetingAr] = useState<string | null>(null);
  const [optOutEn, setOptOutEn] = useState<string | null>(null);
  const [optOutAr, setOptOutAr] = useState<string | null>(null);
  const [disclosureEn, setDisclosureEn] = useState<string | null>(null);
  const [disclosureAr, setDisclosureAr] = useState<string | null>(null);
  const [agentHint, setAgentHint] = useState<boolean | null>(null);
  const [followUps, setFollowUps] = useState<boolean | null>(null);
  const [ownerFallback, setOwnerFallback] = useState<boolean | null>(null);
  const [recipients, setRecipients] = useState<ReportRecipient[] | null>(null);
  const [recipientDraft, setRecipientDraft] = useState({ name: "", contact: "", weekday: "1", time: "09:00" });
  const [preview, setPreview] = useState<ListingPreview | null>(null);
  const [agentPreview, setAgentPreview] = useState<{
    csv: string;
    valid: boolean;
    errors: Array<{ row: number; message: string }>;
    toCreate: string[];
    toUpdate: string[];
  } | null>(null);

  useEffect(() => {
    if (settingsPoll.data && !form) setForm(settingsPoll.data);
    if (exportUrl === null && settingsPoll.data) setExportUrl(settingsPoll.data.leadExportUrl ?? "");
    if (complaintText === null && settingsPoll.data) {
      setComplaintText((settingsPoll.data.complaintKeywords ?? []).join(", "));
    }
    if (vipBudget === null && settingsPoll.data) setVipBudget(settingsPoll.data.vipBudgetAed ? String(settingsPoll.data.vipBudgetAed) : "");
    if (steps === null && settingsPoll.data) setSteps(settingsPoll.data.questionSteps ?? DEFAULT_QUESTION_STEPS);
    if (faqs === null && settingsPoll.data) setFaqs(settingsPoll.data.faqs ?? []);
    if (greetingEn === null && settingsPoll.data) setGreetingEn(settingsPoll.data.greetingEn ?? "");
    if (greetingAr === null && settingsPoll.data) setGreetingAr(settingsPoll.data.greetingAr ?? "");
    if (optOutEn === null && settingsPoll.data) setOptOutEn(settingsPoll.data.optOutEn ?? "");
    if (optOutAr === null && settingsPoll.data) setOptOutAr(settingsPoll.data.optOutAr ?? "");
    if (disclosureEn === null && settingsPoll.data) setDisclosureEn(settingsPoll.data.disclosureEn ?? "");
    if (disclosureAr === null && settingsPoll.data) setDisclosureAr(settingsPoll.data.disclosureAr ?? "");
    if (agentHint === null && settingsPoll.data) setAgentHint(settingsPoll.data.agentHint === true);
    if (followUps === null && settingsPoll.data) setFollowUps(settingsPoll.data.followUpsEnabled !== false);
    if (ownerFallback === null && settingsPoll.data) setOwnerFallback(settingsPoll.data.reportOwnerFallback !== false);
    if (recipients === null && settingsPoll.data) setRecipients(settingsPoll.data.reportRecipients ?? []);
  }, [settingsPoll.data, form, exportUrl, complaintText, vipBudget, steps, faqs, greetingEn, greetingAr, optOutEn, optOutAr, disclosureEn, disclosureAr, agentHint, followUps, ownerFallback, recipients]);

  async function save() {
    if (!form) return;
    const payload = { ...form };
    delete payload.leadExportUrl;
    delete payload.leadExportSecretSet;
    delete payload.leadExportStatus;
    delete payload.leadExportError;
    delete payload.leadExportAt;
    if (complaintText !== null) {
      payload.complaintKeywords = complaintText
        .split(/[,;\n]/)
        .map((item) => item.trim())
        .filter(Boolean);
    }
    if (vipBudget !== null) payload.vipBudgetAed = vipBudget.trim() ? Number(vipBudget) : null;
    if (steps) payload.questionSteps = steps;
    if (faqs) payload.faqs = faqs;
    if (greetingEn !== null) payload.greetingEn = greetingEn;
    if (greetingAr !== null) payload.greetingAr = greetingAr;
    if (optOutEn !== null) payload.optOutEn = optOutEn;
    if (optOutAr !== null) payload.optOutAr = optOutAr;
    if (disclosureEn !== null) payload.disclosureEn = disclosureEn;
    if (disclosureAr !== null) payload.disclosureAr = disclosureAr;
    if (agentHint !== null) payload.agentHint = agentHint;
    if (followUps !== null) payload.followUpsEnabled = followUps;
    if (ownerFallback !== null) payload.reportOwnerFallback = ownerFallback;
    if (recipients) payload.reportRecipients = recipients;
    await deskSend("/api/desk/settings", "PUT", payload);
    setNotice(t.saved);
  }

  async function saveExport() {
    await deskSend("/api/desk/settings", "PUT", {
      leadExportUrl: exportUrl ?? "",
      ...(exportSecret.trim() ? { leadExportSecret: exportSecret.trim() } : {}),
    });
    setExportSecret("");
    setNotice(t.saved);
  }

  async function reset() {
    if (!window.confirm(t.resetConfirm)) return;
    await deskSend("/api/desk/admin/reset", "POST");
    setNotice(t.demoReset);
  }

  async function importFromUrl() {
    const url = listingUrl.trim();
    if (!url) return;
    const result = (await deskSend("/api/desk/listings/import-url?mode=dry-run&strategy=replace", "POST", { url })) as ListingPreview;
    setPreview(result);
    setNotice(result.valid ? "Preview ready." : "Fix the rows below before applying.");
  }

  async function importFile(file: File | null) {
    if (!file) return;
    const csv = await file.text();
    const result = (await deskSend("/api/desk/listings/import?mode=dry-run&strategy=replace", "POST", { csv })) as ListingPreview;
    setPreview({ ...result, csv });
    setNotice(result.valid ? "Preview ready." : "Fix the rows below before applying.");
  }

  async function importAgents(file: File | null) {
    if (!file) return;
    const csv = await file.text();
    const preview = await deskSend("/api/desk/agents/import?mode=dry-run", "POST", { csv });
    setAgentPreview({ ...preview, csv });
    setNotice(preview.valid ? "Agent preview ready. Confirm to apply it." : preview.errors?.[0]?.message || "Fix the agent file");
  }

  async function applyAgents() {
    if (!agentPreview?.csv || !agentPreview.valid) return;
    const result = await deskSend("/api/desk/agents/import?mode=apply", "POST", { csv: agentPreview.csv, confirm: true });
    setAgentPreview(null);
    setNotice(`Imported ${result.imported} agents.`);
  }

  async function applyImport() {
    if (!preview?.valid) return;
    const result = preview.csv
      ? await deskSend("/api/desk/listings/import?mode=apply&strategy=replace", "POST", { csv: preview.csv })
      : await deskSend("/api/desk/listings/import-url?mode=apply&strategy=replace", "POST", { url: listingUrl.trim() });
    setPreview(null);
    setNotice(`Imported ${result.imported} listings.`);
  }

  const areaNames = form?.areas?.map((area) => area.name) ?? AREAS;

  if (!form) {
    return (
      <div className="p-6" aria-busy="true">
        <div className="h-8 w-40 animate-pulse rounded bg-surface-sunken" />
        <p className="sb-label mt-4">{t.loading}</p>
      </div>
    );
  }

  return (
    <div className="grid h-full gap-4 overflow-auto p-5 sm:p-6 lg:grid-cols-2">
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5">
        <h1 className="text-[28px] font-semibold tracking-tight">{t.settingsTitle}</h1>
        <p className="text-sm text-text-muted">{t.settingsHelp}</p>
        <label className={labelClass}>
          {t.brokerageName}
          <input className={cn(inputClass, "mt-1")} value={form.brokerageName} onChange={(event) => setForm({ ...form, brokerageName: event.target.value })} />
        </label>
        <label className={labelClass}>
          Greeting (English)
          <textarea className={cn(inputClass, "mt-1 min-h-16")} placeholder="Hello, I'm the assistant for {brand}." value={greetingEn ?? ""} onChange={(event) => setGreetingEn(event.target.value)} />
        </label>
        <label className={labelClass}>
          Greeting (Arabic)
          <textarea className={cn(inputClass, "mt-1 min-h-16")} dir="rtl" placeholder="{brand}" value={greetingAr ?? ""} onChange={(event) => setGreetingAr(event.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={agentHint === true} onChange={(event) => setAgentHint(event.target.checked)} />
          Show “Reply AGENT” in the default greeting
        </label>
        {product ? (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={followUps !== false}
              onChange={(event) => setFollowUps(event.target.checked)}
            />
            <span>
              {t.followUps}
              <span className="mt-1 block text-text-muted">{t.followUpsHelp}</span>
            </span>
          </label>
        ) : null}
        <label className={labelClass}>
          Opt-out confirmation (English)
          <textarea className={cn(inputClass, "mt-1 min-h-16")} value={optOutEn ?? ""} onChange={(event) => setOptOutEn(event.target.value)} />
        </label>
        <label className={labelClass}>
          Opt-out confirmation (Arabic)
          <textarea className={cn(inputClass, "mt-1 min-h-16")} dir="rtl" value={optOutAr ?? ""} onChange={(event) => setOptOutAr(event.target.value)} />
        </label>
        <label className={labelClass}>
          {t.disclosureEn}
          <textarea className={cn(inputClass, "mt-1 min-h-16")} placeholder="You're chatting with {brand}'s AI assistant; an agent can take over anytime." value={disclosureEn ?? ""} onChange={(event) => setDisclosureEn(event.target.value)} />
        </label>
        <label className={labelClass}>
          {t.disclosureAr}
          <textarea className={cn(inputClass, "mt-1 min-h-16")} dir="rtl" value={disclosureAr ?? ""} onChange={(event) => setDisclosureAr(event.target.value)} />
        </label>
        <p className="text-sm text-text-muted">{product ? t.disclosureLocked : t.disclosureHelp}</p>
        <a className="text-sm font-medium text-accent-text" href="/api/desk/consent/export">
          {t.consentExport}
        </a>
        <label className={labelClass}>
          {t.slaMinutes}
          <input className={cn(inputClass, "mt-1 font-mono tabular-nums")} type="number" step="0.05" value={form.slaMinutes} onChange={(event) => setForm({ ...form, slaMinutes: Number(event.target.value) })} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.shadowMode} onChange={(event) => setForm({ ...form, shadowMode: event.target.checked })} />
          {t.shadowHelp}
        </label>
        <label className={labelClass}>
          Complaint keywords
          <textarea
            className={cn(inputClass, "mt-1 min-h-16")}
            placeholder="Leave empty to keep escalation off"
            value={complaintText ?? ""}
            onChange={(event) => setComplaintText(event.target.value)}
          />
        </label>
        <label className={labelClass}>
          VIP budget (AED)
          <input
            className={cn(inputClass, "mt-1 font-mono")}
            dir="ltr"
            type="number"
            min="0"
            placeholder="Off"
            value={vipBudget ?? ""}
            onChange={(event) => setVipBudget(event.target.value)}
          />
        </label>
        <div className="flex flex-col gap-1">
          {(steps ?? []).map((step, index) => (
            <div key={step.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={step.enabled}
                onChange={(event) =>
                  setSteps((current) =>
                    (current ?? []).map((item) => (item.id === step.id ? { ...item, enabled: event.target.checked } : item)),
                  )
                }
              />
              <span className="w-40">{step.id === "uae" ? "Already in the UAE?" : step.id}</span>
              <button
                type="button"
                className={btnSecondary}
                disabled={index === 0}
                onClick={() =>
                  setSteps((current) => {
                    const next = [...(current ?? [])];
                    const [row] = next.splice(index, 1);
                    next.splice(index - 1, 0, row);
                    return next;
                  })
                }
              >
                Up
              </button>
              <button
                type="button"
                className={btnSecondary}
                disabled={index === (steps?.length ?? 1) - 1}
                onClick={() =>
                  setSteps((current) => {
                    const next = [...(current ?? [])];
                    const [row] = next.splice(index, 1);
                    next.splice(index + 1, 0, row);
                    return next;
                  })
                }
              >
                Down
              </button>
            </div>
          ))}
        </div>
        <div id="faqs" className="flex scroll-mt-4 flex-col gap-2 text-sm">
          {(faqs ?? []).map((faq) => (
            <div key={faq.label} className="rounded-md border border-border p-2">
              <div className="flex items-center justify-between gap-2">
                <b>{faq.label}</b>
                <button type="button" className={btnSecondary} onClick={() => setFaqs((current) => (current ?? []).filter((item) => item.label !== faq.label))}>
                  Remove
                </button>
              </div>
              <p>{faq.answerEn}</p>
              <p dir="rtl">{faq.answerAr}</p>
            </div>
          ))}
          <input className={inputClass} placeholder="FAQ label" value={faqDraft.label} onChange={(event) => setFaqDraft({ ...faqDraft, label: event.target.value })} />
          <input className={inputClass} placeholder="Approved English answer" value={faqDraft.answerEn} onChange={(event) => setFaqDraft({ ...faqDraft, answerEn: event.target.value })} />
          <input className={inputClass} dir="rtl" placeholder="الإجابة المعتمدة" value={faqDraft.answerAr} onChange={(event) => setFaqDraft({ ...faqDraft, answerAr: event.target.value })} />
          <input className={inputClass} placeholder="Keywords, separated by ;" value={faqDraft.keywords} onChange={(event) => setFaqDraft({ ...faqDraft, keywords: event.target.value })} />
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              if (!faqDraft.label.trim() || !faqDraft.answerEn.trim() || !faqDraft.answerAr.trim()) return;
              const entry: FaqEntry = {
                label: faqDraft.label.trim(),
                answerEn: faqDraft.answerEn.trim(),
                answerAr: faqDraft.answerAr.trim(),
                keywords: faqDraft.keywords.split(/[;,]/).map((item) => item.trim()).filter(Boolean),
              };
              setFaqs((current) => [...(current ?? []).filter((item) => item.label !== entry.label), entry]);
              setFaqDraft({ label: "", answerEn: "", answerAr: "", keywords: "" });
            }}
          >
            Add FAQ
          </button>
        </div>
        <label className={labelClass}>
          {t.managerName}
          <input className={cn(inputClass, "mt-1")} value={form.managerName} onChange={(event) => setForm({ ...form, managerName: event.target.value })} />
        </label>
        <label className={labelClass}>
          {t.managerPhone}
          <input className={cn(inputClass, "mt-1 font-mono")} dir="ltr" value={form.managerPhone} onChange={(event) => setForm({ ...form, managerPhone: event.target.value })} />
        </label>
        {product ? <PortalEmailPanel notice={setNotice} /> : null}
        <p className="text-sm text-text-muted">The lead's phone number and name are sent to this URL.</p>
        <label className={labelClass}>
          Lead export URL
          <input
            className={cn(inputClass, "mt-1 font-mono")}
            dir="ltr"
            placeholder="https://"
            value={exportUrl ?? ""}
            onChange={(event) => setExportUrl(event.target.value)}
          />
        </label>
        <label className={labelClass}>
          Lead export secret
          <input
            className={cn(inputClass, "mt-1 font-mono")}
            dir="ltr"
            type="password"
            autoComplete="new-password"
            placeholder={settingsPoll.data?.leadExportSecretSet ? "Saved. Enter a new secret to replace it." : "Optional"}
            value={exportSecret}
            onChange={(event) => setExportSecret(event.target.value)}
          />
        </label>
        <p className="text-sm text-text-muted">
          {settingsPoll.data?.leadExportStatus
            ? `Last delivery ${settingsPoll.data.leadExportStatus}${settingsPoll.data.leadExportError ? `: ${settingsPoll.data.leadExportError}` : ""}${settingsPoll.data.leadExportAt ? ` · ${settingsPoll.data.leadExportAt}` : ""}`
            : "No lead export delivery yet."}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => void saveExport()} className={btnSecondary}>
            Save export
          </button>
          {settingsPoll.data?.leadExportSecretSet ? (
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setExportSecret("");
                void deskSend("/api/desk/settings", "PUT", { leadExportSecret: "" }).then(() => setNotice(t.saved));
              }}
            >
              Clear secret
            </button>
          ) : null}
        </div>
        {product ? <CrmWebhookPanel notice={setNotice} /> : null}
        <div className="flex flex-col gap-2 text-sm">
          <p className="font-medium">Weekly report recipients</p>
          {product ? (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={ownerFallback !== false}
                onChange={(event) => setOwnerFallback(event.target.checked)}
              />
              <span>
                {t.reportOwnerFallback}
                <span className="mt-1 block text-text-muted">{t.reportOwnerFallbackHelp}</span>
              </span>
            </label>
          ) : null}
          {(recipients ?? []).map((recipient) => (
            <div key={`${recipient.contact}-${recipient.weekday}-${recipient.time}`} className="flex items-center justify-between gap-2">
              <span>
                {recipient.name} · <span dir="ltr">{recipient.contact}</span> · {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][recipient.weekday]} {recipient.time}
              </span>
              <button type="button" className={btnSecondary} onClick={() => setRecipients((current) => (current ?? []).filter((item) => item !== recipient))}>
                Remove
              </button>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <input className={inputClass} placeholder="Name" value={recipientDraft.name} onChange={(event) => setRecipientDraft({ ...recipientDraft, name: event.target.value })} />
            <input className={cn(inputClass, "font-mono")} dir="ltr" placeholder="Email or phone" value={recipientDraft.contact} onChange={(event) => setRecipientDraft({ ...recipientDraft, contact: event.target.value })} />
            <select className={inputClass} value={recipientDraft.weekday} onChange={(event) => setRecipientDraft({ ...recipientDraft, weekday: event.target.value })}>
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, index) => (
                <option key={day} value={index}>
                  {day}
                </option>
              ))}
            </select>
            <input className={cn(inputClass, "font-mono")} dir="ltr" type="time" value={recipientDraft.time} onChange={(event) => setRecipientDraft({ ...recipientDraft, time: event.target.value })} />
          </div>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              const name = recipientDraft.name.trim();
              const contact = recipientDraft.contact.trim();
              if (!name || !contact || !recipientDraft.time) return;
              setRecipients((current) => [
                ...(current ?? []),
                { name, contact, weekday: Number(recipientDraft.weekday), time: recipientDraft.time },
              ]);
              setRecipientDraft({ name: "", contact: "", weekday: "1", time: "09:00" });
            }}
          >
            Add recipient
          </button>
          <p className="text-text-muted">{weeklyReportNote((recipients ?? []).length, product ? ownerFallback !== false : false, locale)}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void save()} className={btnPrimary}>
            {t.save}
          </button>
          {product ? null : (
            <button type="button" onClick={() => void reset()} className={btnDanger}>
              {t.reset}
            </button>
          )}
        </div>
        {notice ? <p className="text-sm text-success">{notice}</p> : null}
        <WhatsAppConnect onNotice={setNotice} allowConnect={allowConnect} />
      </section>
      <section id="agents" className="rounded-lg border border-border bg-surface p-5">
        <h2 className="text-2xl font-semibold">{t.agentsTitle}</h2>
        <p className="mb-3 text-sm text-text-muted">{t.agentsHelp}</p>
        <div className="flex flex-col gap-3">
          {(agentsPoll.data ?? []).map((agent) => (
            <AgentRow
              key={agent.id}
              agent={agent}
              areaNames={areaNames}
              onChange={() => setNotice(t.agentUpdated)}
            />
          ))}
        </div>
        <AddAgent areaNames={areaNames} onAdd={() => setNotice(t.agentAdded)} />
        <input
          className="mt-2 text-sm"
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => void importAgents(event.target.files?.[0] ?? null)}
        />
        {agentPreview ? (
          <div className="mt-2 text-sm">
            <p>
              Create {agentPreview.toCreate.length} · update {agentPreview.toUpdate.length}
            </p>
            {agentPreview.errors.length ? (
              <ul className="mt-1 text-danger">
                {agentPreview.errors.map((error) => (
                  <li key={`${error.row}-${error.message}`}>
                    Row {error.row}: {error.message}
                  </li>
                ))}
              </ul>
            ) : null}
            <button type="button" className={cn(btnPrimary, "mt-2")} disabled={!agentPreview.valid} onClick={() => void applyAgents()}>
              Confirm agent import
            </button>
          </div>
        ) : null}
        <h2 id="listings" className="mt-6 scroll-mt-4 text-2xl font-semibold">{t.listings}</h2>
        <p className="text-sm text-text-muted">
          {listingsPoll.data?.length ?? 0} · ref, title, community, building, purpose, bedrooms, bathrooms, sizeSqft, priceAed, furnishing, description.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <input className="text-sm" type="file" accept=".csv,text/csv" onChange={(event) => void importFile(event.target.files?.[0] ?? null)} />
          <a className="text-sm underline" href="/api/desk/listings/template">
            Download template
          </a>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            className={cn(inputClass, "min-w-0 flex-1 font-mono")}
            dir="ltr"
            placeholder="https://docs.google.com/.../pub?output=csv"
            value={listingUrl}
            onChange={(event) => setListingUrl(event.target.value)}
          />
          <button type="button" className={btnSecondary} onClick={() => void importFromUrl()}>
            Preview URL
          </button>
        </div>
        {preview ? (
          <div className="mt-3 text-sm">
            <p>
              Create {preview.toCreate.length} · update {preview.toUpdate.length} · deactivate {preview.toDeactivate.length}
            </p>
            {preview.errors.length ? (
              <ul className="mt-2 text-danger">
                {preview.errors.map((error) => (
                  <li key={`${error.row}-${error.field}`}>
                    Row {error.row} · {error.field}: {error.message}
                  </li>
                ))}
              </ul>
            ) : (
              <table className="mt-2 w-full text-start">
                <tbody>
                  {preview.toCreate.concat(preview.toUpdate).map((ref) => (
                    <tr key={ref} className="border-b border-border">
                      <td className="py-1 font-mono">{ref}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <button type="button" className={cn(btnPrimary, "mt-3")} disabled={!preview.valid} onClick={() => void applyImport()}>
              Apply
            </button>
          </div>
        ) : null}
        <ul className="mt-3 max-h-48 overflow-auto text-sm">
          {(listingsPoll.data ?? []).map((listing) => (
            <li key={listing.id} className="border-b border-border py-1">
              <span lang="en" className="sb-ltr font-mono">
                {listing.ref}
              </span>{" "}
              · {listing.building} · {listing.community} · {listing.purpose} ·{" "}
              <span className="sb-price font-mono tabular-nums">AED {listing.priceAed.toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function AgentRow({ agent, areaNames, onChange }: { agent: Agent; areaNames: string[]; onChange: () => void }) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const [name, setName] = useState(agent.name);
  const [phone, setPhone] = useState(agent.phone);
  const [languages, setLanguages] = useState(agent.languages);
  const [areas, setAreas] = useState(agent.areas);
  const [active, setActive] = useState(agent.active);
  const [gender, setGender] = useState(agent.gender ?? "");
  const [brn, setBrn] = useState(agent.brn ?? "");
  const [isFallback, setFallback] = useState(Boolean(agent.isFallback));
  const [maxOpenLeads, setMaxOpenLeads] = useState(agent.maxOpenLeads == null ? "" : String(agent.maxOpenLeads));

  function toggle(list: string[], value: string, set: (next: string[]) => void) {
    set(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }

  return (
    <div className="rounded-lg border border-border p-3 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} />
        <input className={cn(inputClass, "font-mono")} dir="ltr" value={phone} onChange={(event) => setPhone(event.target.value)} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {["en", "ar"].map((lang) => (
          <label key={lang} className="flex items-center gap-1">
            <input type="checkbox" checked={languages.includes(lang)} onChange={() => toggle(languages, lang, setLanguages)} />
            {lang}
          </label>
        ))}
        {areaNames.map((area) => (
          <label key={area} className="flex items-center gap-1">
            <input type="checkbox" checked={areas.includes(area)} onChange={() => toggle(areas, area, setAreas)} />
            {area}
          </label>
        ))}
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
          {t.active}
        </label>
        <label className="flex items-center gap-1">
          gender
          <select className={inputClass} value={gender} onChange={(event) => setGender(event.target.value)}>
            <option value="">—</option>
            <option value="female">female</option>
            <option value="male">male</option>
          </select>
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={isFallback} onChange={(event) => setFallback(event.target.checked)} />
          fallback
        </label>
        <label className="flex items-center gap-1">
          BRN
          <input className={cn(inputClass, "w-24 font-mono")} dir="ltr" value={brn} onChange={(event) => setBrn(event.target.value)} />
        </label>
        <label className="flex items-center gap-1">
          max open
          <input className={cn(inputClass, "w-16 font-mono")} value={maxOpenLeads} onChange={(event) => setMaxOpenLeads(event.target.value)} />
        </label>
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" className={cn(btnPrimary, "h-[30px] px-3 text-xs")} onClick={() => void deskSend(`/api/desk/agents/${agent.id}`, "PATCH", { name, phone, languages, areas, active, gender: gender || null, brn: brn.trim() || null, isFallback, maxOpenLeads: maxOpenLeads.trim() ? Number(maxOpenLeads) : null }).then(onChange)}>
          {t.saveAgent}
        </button>
        <button type="button" className={cn(btnSecondary, "h-[30px] px-3 text-xs")} onClick={() => void deskSend(`/api/desk/agents/${agent.id}`, "DELETE").then(onChange)}>
          {t.remove}
        </button>
      </div>
    </div>
  );
}

function AddAgent({ areaNames, onAdd }: { areaNames: string[]; onAdd: () => void }) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+9715");
  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void deskSend("/api/desk/agents", "POST", { name, phone, languages: ["en"], areas: areaNames.slice(0, 1) }).then(() => {
          setName("");
          onAdd();
        });
      }}
    >
      <input className={cn(inputClass, "flex-1")} placeholder={t.newAgent} value={name} onChange={(event) => setName(event.target.value)} />
      <input className={cn(inputClass, "w-40 font-mono")} dir="ltr" value={phone} onChange={(event) => setPhone(event.target.value)} />
      <button className={btnSecondary} type="submit">
        {t.add}
      </button>
    </form>
  );
}
