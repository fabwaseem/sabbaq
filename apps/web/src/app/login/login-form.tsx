"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function LoginForm({ brokerageName }: { brokerageName: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!response.ok) {
      setError("That password doesn't match DEMO_PASSWORD.");
      return;
    }
    router.push("/simulator");
    router.refresh();
  }

  return (
    <main className="min-h-screen grid place-items-center px-4">
      <form onSubmit={submit} className="w-full max-w-md rounded-3xl bg-white p-8 shadow-phone border border-line">
        <p className="text-sm font-semibold text-navy">{brokerageName}</p>
        <h1 className="font-display text-4xl text-navy mt-2">Every lead, answered first.</h1>
        <p className="text-sm text-slate-600 mt-3">
          The demo desk for a Dubai brokerage. Password protection is enough for a Loom and a live call.
        </p>
        <label className="block mt-6 text-sm font-medium" htmlFor="password">
          Password
        </label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="mt-2 w-full rounded-xl border border-line px-3 py-2"
          autoFocus
        />
        {error ? <p className="text-sm text-bad mt-2">{error}</p> : null}
        <button type="submit" className="mt-5 w-full rounded-xl bg-navy text-white py-2.5 font-medium">
          Open the desk
        </button>
        <p className="text-xs text-slate-500 mt-4">Local default is the value of DEMO_PASSWORD, which ships as demo.</p>
      </form>
    </main>
  );
}
