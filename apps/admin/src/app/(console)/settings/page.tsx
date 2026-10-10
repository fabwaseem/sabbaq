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
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Settings</p>
        <h1 className="text-2xl font-semibold tracking-tight">Defaults</h1>
      </div>
      <p className="text-sm text-muted-foreground">Quiet hours and SLA apply to a new workspace. Existing rows keep their own hours. Signup off stays closed even when mail is configured. Captcha off is ignored in production.</p>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <form action={saveSettings} className="flex flex-col gap-2 text-sm">
        {FIELDS.map(([key, label]) => (
          <label key={key} className="flex flex-col gap-1">
            <span className="text-muted-foreground">{label}</span>
            <input name={key} defaultValue={settings[key] ?? ""} className="rounded-md border px-2 py-1" />
          </label>
        ))}
        <button type="submit" className="w-fit rounded-md border px-2 py-1">Save</button>
      </form>
      <ul className="text-sm text-muted-foreground">
        {Object.entries(body?.prices ?? {}).map(([plan, price]) => <li key={plan}>{plan} · {price.usd} USD · {price.aed} AED</li>)}
        {Object.entries(body?.plans ?? {}).map(([plan, limits]) => <li key={`${plan}-cap`}>{plan} cap · {limits.llmMonthlyCapUsd ?? "—"} USD</li>)}
      </ul>
    </section>
  );
}
