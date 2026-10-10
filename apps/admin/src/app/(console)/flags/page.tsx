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
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">System</p>
        <h1 className="text-2xl font-semibold tracking-tight">Kill switches</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="flex flex-col gap-3">
        {KILLS.map((item) => {
          const on = kills[item.key] === true;
          return (
            <li key={item.key} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-3">
              <div>
                <p className="text-sm font-medium">{item.label}</p>
                <p className="font-mono text-xs text-muted-foreground">{item.key}</p>
              </div>
              <form action={setKillSwitch.bind(null, item.key, !on)}>
                <button type="submit" className={on ? "rounded-md bg-destructive px-3 py-1.5 text-sm text-destructive-foreground" : "rounded-md border border-border px-3 py-1.5 text-sm"}>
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
