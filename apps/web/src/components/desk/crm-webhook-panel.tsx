"use client";

import { useEffect, useState } from "react";
import { deskSend, usePoll } from "@/lib/use-poll";
import type { Settings } from "@/lib/types";
import { copy } from "@/lib/i18n";
import { usePrefs } from "../preferences";
import { btnSecondary, inputClass, labelClass } from "../ui";

interface Delivery {
  id: string;
  event: string;
  status: string;
  attempts: number;
  lastStatus: number | null;
  lastError: string | null;
  createdAt: string;
  deliveredAt: string | null;
}

export function CrmWebhookPanel({ notice }: { notice: (text: string) => void }) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const settings = usePoll<Settings>("/api/desk/settings", 8000);
  const deliveries = usePoll<Delivery[]>("/api/desk/crm/deliveries", 8000);
  const [url, setUrl] = useState<string | null>(null);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (url === null && settings.data) setUrl(settings.data.crmWebhookUrl ?? "");
  }, [settings.data, url]);

  async function save() {
    setBusy(true);
    try {
      await deskSend("/api/desk/settings", "PUT", {
        crmWebhookUrl: url ?? "",
        ...(secret.trim() ? { crmWebhookSecret: secret.trim() } : {}),
      });
      setSecret("");
      notice(t.saved);
    } catch (error) {
      notice(error instanceof Error ? error.message : t.crmWebhook);
    } finally {
      setBusy(false);
    }
  }

  async function clearSecret() {
    setSecret("");
    await deskSend("/api/desk/settings", "PUT", { crmWebhookSecret: "" });
    notice(t.saved);
  }

  async function sendTest() {
    setBusy(true);
    try {
      await deskSend("/api/desk/crm/test", "POST");
      notice(t.saved);
    } catch (error) {
      notice(error instanceof Error ? error.message : t.crmTest);
    } finally {
      setBusy(false);
    }
  }

  async function resend(id: string) {
    try {
      await deskSend(`/api/desk/crm/deliveries/${id}/resend`, "POST");
      notice(t.saved);
    } catch (error) {
      notice(error instanceof Error ? error.message : t.crmResend);
    }
  }

  return (
    <section className="flex flex-col gap-2 border-t border-border pt-4">
      <h2 className="font-medium">{t.crmWebhook}</h2>
      <p className="text-sm text-text-muted">{t.crmWebhookHelp}</p>
      <label className={labelClass}>
        {t.crmWebhookUrl}
        <input
          className={`${inputClass} mt-1 font-mono`}
          dir="ltr"
          placeholder="https://"
          value={url ?? ""}
          onChange={(event) => setUrl(event.target.value)}
        />
      </label>
      <label className={labelClass}>
        {t.crmWebhookSecret}
        <input
          className={`${inputClass} mt-1 font-mono`}
          dir="ltr"
          type="password"
          autoComplete="new-password"
          placeholder={settings.data?.crmWebhookSecretSet ? t.crmWebhookSecretPlaceholder : t.crmWebhookSecretEmpty}
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnSecondary} disabled={busy} onClick={() => void save()}>
          {t.crmSave}
        </button>
        {settings.data?.crmWebhookSecretSet ? (
          <button type="button" className={btnSecondary} onClick={() => void clearSecret()}>
            {t.crmClearSecret}
          </button>
        ) : null}
        <button type="button" className={btnSecondary} disabled={busy || !settings.data?.crmWebhookUrl || !settings.data?.crmWebhookSecretSet} onClick={() => void sendTest()}>
          {t.crmTest}
        </button>
      </div>
      <p className="text-sm text-text-muted">{t.crmTestHelp}</p>
      <h3 className="font-medium">{t.crmDeliveries}</h3>
      {(deliveries.data ?? []).length === 0 ? <p className="text-sm text-text-muted">{t.crmNoDeliveries}</p> : null}
      <ul className="flex flex-col gap-2 text-sm">
        {(deliveries.data ?? []).map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-1">
            <span>
              <span className="font-mono" dir="ltr">
                {row.event}
              </span>{" "}
              · {row.status}
              {row.lastError ? ` · ${row.lastError}` : ""} · {row.attempts}
            </span>
            <button type="button" className={btnSecondary} onClick={() => void resend(row.id)}>
              {t.crmResend}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
