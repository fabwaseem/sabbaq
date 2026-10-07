"use client";

import { useEffect, useState } from "react";
import { deskSend, usePoll } from "@/lib/use-poll";
import type { Agent, Listing, Settings } from "@/lib/types";
import { useEmbeddedSignup, type EmbeddedSignupConfig } from "@/lib/use-embedded-signup";

const AREAS = ["JVC", "Dubai Marina", "Downtown", "Business Bay", "Dubai Hills"];

interface ConnectionStatus {
  connected: boolean;
  displayNumber: string | null;
  verifiedName: string | null;
  wabaId: string | null;
  tokenStatus: "missing" | "ok" | "expiring" | "expired";
  daysLeft: number | null;
  tokenExpiresAt: string | null;
  source: string | null;
}

function WhatsAppConnect({ onNotice }: { onNotice: (text: string) => void }) {
  const configPoll = usePoll<EmbeddedSignupConfig>("/api/desk/whatsapp/signup", 15000);
  const connectionPoll = usePoll<ConnectionStatus>("/api/desk/whatsapp/connection", 8000);
  const { sdkReady, launching, launch } = useEmbeddedSignup(configPoll.data ?? undefined);
  const connection = connectionPoll.data;
  const warn = connection?.tokenStatus === "expiring" || connection?.tokenStatus === "expired";

  async function connect() {
    try {
      const result = await launch();
      if (!result) return;
      await deskSend("/api/desk/whatsapp/signup", "POST", result);
      onNotice("WhatsApp connected. The token is stored encrypted and expires in 60 days.");
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "WhatsApp signup failed");
    }
  }

  return (
    <div className="mt-4 rounded-2xl border border-line bg-sand p-4 flex flex-col gap-2">
      <h2 className="font-display text-xl text-navy">Connect WhatsApp</h2>
      <p className="text-sm text-slate-600">
        Embedded Signup v4 on the existing Tech Provider app. One brokerage, one WhatsApp Business
        Account. The phone simulator keeps working either way and never calls Meta.
      </p>
      {!configPoll.data?.available ? (
        <p className="text-sm">
          Signup is not configured. Set <code>META_APP_ID</code> and <code>META_ES_CONFIG_ID</code>. The
          simulator does not need them.
        </p>
      ) : null}
      {connection?.connected ? (
        <p className="text-sm">
          Connected {connection.displayNumber || "number"}
          {connection.verifiedName ? ` · ${connection.verifiedName}` : ""}
          {connection.daysLeft != null ? ` · token ${connection.daysLeft} days left` : ""}
        </p>
      ) : (
        <p className="text-sm">No number connected yet.</p>
      )}
      {warn ? (
        <p className="text-sm text-bad">
          {connection?.tokenStatus === "expired"
            ? "The WhatsApp token has expired. Run Embedded Signup again for this brokerage. Meta does not refresh it."
            : `This token expires ${connection?.tokenExpiresAt ? new Date(connection.tokenExpiresAt).toLocaleDateString("en-GB") : "soon"}. Re-authorise before it lapses.`}
        </p>
      ) : null}
      <button
        type="button"
        disabled={!configPoll.data?.available || !sdkReady || launching}
        onClick={() => void connect()}
        className="self-start rounded-full bg-clay text-white px-4 py-2 text-sm disabled:opacity-50"
      >
        {launching ? "Opening Meta…" : connection?.connected ? "Re-authorise WhatsApp" : "Connect WhatsApp"}
      </button>
    </div>
  );
}

export function SettingsForm() {
  const settingsPoll = usePoll<Settings>("/api/desk/settings", 5000);
  const agentsPoll = usePoll<Agent[]>("/api/desk/agents", 5000);
  const listingsPoll = usePoll<Listing[]>("/api/desk/listings", 8000);
  const [form, setForm] = useState<Settings | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (settingsPoll.data && !form) setForm(settingsPoll.data);
  }, [settingsPoll.data, form]);

  async function save() {
    if (!form) return;
    await deskSend("/api/desk/settings", "PUT", form);
    setNotice("Saved.");
  }

  async function reset() {
    if (!window.confirm("Clear every conversation and restore the sample listings and agents? The brokerage name and SLA stay.")) return;
    await deskSend("/api/desk/admin/reset", "POST");
    setNotice("Demo reset.");
  }

  async function importFile(file: File | null) {
    if (!file) return;
    const csv = await file.text();
    const result = await deskSend("/api/desk/listings/import", "POST", { csv });
    setNotice(`Imported ${result.imported} listings.`);
  }

  if (!form) return <p className="text-sm">Loading settings…</p>;

  return (
    <div className="grid lg:grid-cols-[1fr_1fr] gap-4">
      <section className="rounded-3xl bg-white border border-line p-5 flex flex-col gap-3">
        <h1 className="font-display text-3xl text-navy">Settings</h1>
        <p className="text-sm text-slate-600">Rename the desk per prospect. The inbox title becomes “[name] Leads”.</p>
        <label className="text-sm">
          Brokerage name
          <input className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={form.brokerageName} onChange={(event) => setForm({ ...form, brokerageName: event.target.value })} />
        </label>
        <label className="text-sm">
          SLA minutes (0.25 is 15 seconds)
          <input className="mt-1 w-full rounded-xl border border-line px-3 py-2" type="number" step="0.05" value={form.slaMinutes} onChange={(event) => setForm({ ...form, slaMinutes: Number(event.target.value) })} />
        </label>
        <label className="text-sm flex items-center gap-2">
          <input type="checkbox" checked={form.shadowMode} onChange={(event) => setForm({ ...form, shadowMode: event.target.checked })} />
          Shadow mode — drafts wait for Approve
        </label>
        <label className="text-sm">
          Manager name
          <input className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={form.managerName} onChange={(event) => setForm({ ...form, managerName: event.target.value })} />
        </label>
        <label className="text-sm">
          Manager WhatsApp
          <input className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={form.managerPhone} onChange={(event) => setForm({ ...form, managerPhone: event.target.value })} />
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={() => void save()} className="rounded-full bg-navy text-white px-4 py-2 text-sm">
            Save
          </button>
          <button type="button" onClick={() => void reset()} className="rounded-full border border-bad text-bad px-4 py-2 text-sm">
            Reset demo
          </button>
        </div>
        {notice ? <p className="text-sm text-good">{notice}</p> : null}
        <WhatsAppConnect onNotice={setNotice} />
      </section>
      <section className="rounded-3xl bg-white border border-line p-5">
        <h2 className="font-display text-2xl text-navy">Agents and routing</h2>
        <p className="text-sm text-slate-600 mb-3">Area and language first, then round-robin inside that pool.</p>
        <div className="flex flex-col gap-3">
          {(agentsPoll.data ?? []).map((agent) => (
            <AgentRow key={agent.id} agent={agent} onChange={() => setNotice("Agent updated.")} />
          ))}
        </div>
        <AddAgent onAdd={() => setNotice("Agent added.")} />
        <h2 className="font-display text-2xl text-navy mt-6">Listings</h2>
        <p className="text-sm text-slate-600">{listingsPoll.data?.length ?? 0} fictional listings. CSV columns: ref,title,community,building,purpose,bedrooms,bathrooms,sizeSqft,priceAed,furnishing,description.</p>
        <input className="mt-2" type="file" accept=".csv,text/csv" onChange={(event) => void importFile(event.target.files?.[0] ?? null)} />
        <ul className="mt-3 text-sm max-h-48 overflow-auto">
          {(listingsPoll.data ?? []).map((listing) => (
            <li key={listing.id} className="border-b border-line py-1">
              {listing.ref} · {listing.building} · {listing.community} · {listing.purpose} · AED {listing.priceAed.toLocaleString("en-US")}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function AgentRow({ agent, onChange }: { agent: Agent; onChange: () => void }) {
  const [name, setName] = useState(agent.name);
  const [phone, setPhone] = useState(agent.phone);
  const [languages, setLanguages] = useState(agent.languages);
  const [areas, setAreas] = useState(agent.areas);
  const [active, setActive] = useState(agent.active);

  function toggle(list: string[], value: string, set: (next: string[]) => void) {
    set(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }

  return (
    <div className="rounded-2xl border border-line p-3 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <input className="rounded-lg border border-line px-2 py-1" value={name} onChange={(event) => setName(event.target.value)} />
        <input className="rounded-lg border border-line px-2 py-1" value={phone} onChange={(event) => setPhone(event.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2 mt-2">
        {["en", "ar"].map((lang) => (
          <label key={lang} className="flex items-center gap-1">
            <input type="checkbox" checked={languages.includes(lang)} onChange={() => toggle(languages, lang, setLanguages)} />
            {lang}
          </label>
        ))}
        {AREAS.map((area) => (
          <label key={area} className="flex items-center gap-1">
            <input type="checkbox" checked={areas.includes(area)} onChange={() => toggle(areas, area, setAreas)} />
            {area}
          </label>
        ))}
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
          active
        </label>
      </div>
      <div className="flex gap-2 mt-2">
        <button
          type="button"
          className="rounded-full bg-navy text-white px-3 py-1 text-xs"
          onClick={() => void deskSend(`/api/desk/agents/${agent.id}`, "PATCH", { name, phone, languages, areas, active }).then(onChange)}
        >
          Save agent
        </button>
        <button
          type="button"
          className="rounded-full border border-line px-3 py-1 text-xs"
          onClick={() => void deskSend(`/api/desk/agents/${agent.id}`, "DELETE").then(onChange)}
        >
          Remove
        </button>
      </div>
    </div>
  );
}

function AddAgent({ onAdd }: { onAdd: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+9715");
  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void deskSend("/api/desk/agents", "POST", { name, phone, languages: ["en"], areas: ["JVC"] }).then(() => {
          setName("");
          onAdd();
        });
      }}
    >
      <input className="rounded-lg border border-line px-2 py-1 text-sm flex-1" placeholder="New agent" value={name} onChange={(event) => setName(event.target.value)} />
      <input className="rounded-lg border border-line px-2 py-1 text-sm w-40" value={phone} onChange={(event) => setPhone(event.target.value)} />
      <button className="rounded-full border border-line px-3 text-sm" type="submit">
        Add
      </button>
    </form>
  );
}
