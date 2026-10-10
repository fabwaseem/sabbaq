import { adminGet } from "@/lib/admin-fetch";
import { setKillSwitch } from "./actions";

export const dynamic = "force-dynamic";

const KILLS = [
  { key: "kill.sends", label: "Pause WhatsApp sends" },
  { key: "kill.llm", label: "Turn replies off" },
  { key: "kill.checkout", label: "Pause checkout" },
] as const;

export default async function FlagsPage() {
  const loaded = await adminGet("/v1/admin/flags");
  const kills = loaded.ok ? ((loaded.body as { kills?: Record<string, boolean> }).kills ?? {}) : {};
  return (
    <section className="flex max-w-lg flex-col gap-4">
      <div>
        <p className="sb-label">System</p>
        <p className="mt-1 text-[18px] font-semibold leading-[26px] tracking-[-0.01em]">Kill switches</p>
      </div>
      {loaded.ok ? null : <p className="text-sm text-danger">{loaded.error}</p>}
      <ul className="flex flex-col gap-3">
        {KILLS.map((item) => {
          const on = kills[item.key] === true;
          return (
            <li key={item.key} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface shadow-sm px-3 py-3">
              <div>
                <p className="text-sm font-medium">{item.label}</p>
                <p className="font-mono text-xs text-text-muted">{item.key}</p>
              </div>
              <form action={setKillSwitch.bind(null, item.key, !on)}>
                <button type="submit" className={on ? "rounded-md bg-destructive px-3 py-1.5 text-sm text-danger-foreground" : "rounded-md border border-border px-3 py-1.5 text-sm"}>
                  {on ? "On" : "Off"}
                </button>
              </form>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
