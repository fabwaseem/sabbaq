import { adminGet } from "@/lib/admin-fetch";
import { saveSettings } from "./actions";

export const dynamic = "force-dynamic";

type Payload = {
  settings?: Record<string, string | null>;
  plans?: Record<string, { llmMonthlyCapUsd?: number }>;
  prices?: Record<string, { aed: number; usd: number }>;
};

const FIELDS = [
  ["trial.days", "Standard trial days"],
  ["trial.founding_days", "Founding trial days"],
  ["sla.minutes", "SLA minutes for new workspaces"],
  ["quiet.start", "Opening time for new workspaces"],
  ["quiet.end", "Closing time for new workspaces"],
  ["disclosure.en", "English disclosure"],
  ["disclosure.ar", "Arabic disclosure"],
  ["optout.keywords", "Extra opt-out keywords"],
  ["languages", "Languages"],
  ["signup.open", "Signup open"],
  ["signup.captcha", "Captcha"],
  ["signup.allowlist", "Signup allowlist"],
  ["signup.denylist", "Signup denylist"],
] as const;

export default async function SettingsPage() {
  const loaded = await adminGet("/v1/admin/settings");
  const body = loaded.ok ? (loaded.body as Payload) : null;
  const settings = body?.settings ?? {};
  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <div>
        <p className="sb-label">Settings</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Defaults</p>
      </div>
      <p className="text-sm text-text-muted">Quiet hours and SLA apply to a new workspace. Existing rows keep their own hours. Signup off stays closed even when mail is configured. Captcha off is ignored in production.</p>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <form action={saveSettings} className="flex flex-col gap-2 text-sm">
        {FIELDS.map(([key, label]) => (
          <label key={key} className="flex flex-col gap-1">
            <span className="text-text-muted">{label}</span>
            <input name={key} defaultValue={settings[key] ?? ""} className="h-[38px] rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-hidden" />
          </label>
        ))}
        <button type="submit" className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium text-text hover:bg-surface-sunken">Save</button>
      </form>
      <ul className="text-sm text-text-muted">
        {Object.entries(body?.prices ?? {}).map(([plan, price]) => <li key={plan}>{plan} · {price.usd} USD · {price.aed} AED</li>)}
        {Object.entries(body?.plans ?? {}).map(([plan, limits]) => <li key={`${plan}-cap`}>{plan} cap · {limits.llmMonthlyCapUsd ?? "—"} USD</li>)}
      </ul>
    </section>
  );
}
