// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BOOK_MIN_FILL_MS, BookForm } from "@/components/BookForm";

const success = "Thanks. We'll reply on WhatsApp to agree a time.";
const fields = [
  { name: "name", label: "Your name" },
  { name: "brokerage", label: "Brokerage" },
  { name: "phone", label: "WhatsApp number" },
  { name: "agents", label: "Number of agents" },
  { name: "leads", label: "Portal leads a month" },
];

function mount() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(BookForm, {
        locale: "en",
        fields,
        submit: "Request my demo",
        success,
        phoneHelp: "UAE or international.",
        apiUrl: "http://api.test",
      }),
    );
  });
  return { host, root };
}

function fill(form: HTMLFormElement, startedAt: number) {
  const set = (name: string, value: string) => {
    const input = form.elements.namedItem(name) as HTMLInputElement;
    input.value = value;
  };
  set("name", "Layla Hassan");
  set("brokerage", "Palm Crest");
  set("phone", "+971501234567");
  set("agents", "8");
  set("startedAt", String(startedAt));
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("book demo form", () => {
  it("records the spam timer on mount and accepts a submit after the minimum fill time", async () => {
    const { host } = mount();
    const started = host.querySelector<HTMLInputElement>('input[name="startedAt"]');
    expect(started?.value).toMatch(/^\d+$/);
    const mountedAt = Number(started?.value);
    expect(Date.now() - mountedAt).toBeLessThan(BOOK_MIN_FILL_MS);

    const calls: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        calls.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true, saved: true }), { status: 201 });
      }),
    );

    const form = host.querySelector("form");
    if (!form) throw new Error("form missing");
    const loadedAt = Date.now() - BOOK_MIN_FILL_MS - 50;
    fill(form, loadedAt);
    await act(async () => {
      form.requestSubmit();
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].startedAt).toBe(loadedAt);
    expect(Date.now() - Number(calls[0].startedAt)).toBeGreaterThan(BOOK_MIN_FILL_MS);
    expect(calls[0].pagePath).toBe("/en/book");
    expect(host.textContent).toContain(success);
    expect(host.textContent).not.toContain("couldn’t send");
  });

  it("shows success when the phone was already received", async () => {
    const { host } = mount();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: true, duplicate: true }), { status: 200 })),
    );
    const form = host.querySelector("form");
    if (!form) throw new Error("form missing");
    fill(form, Date.now() - BOOK_MIN_FILL_MS - 50);
    await act(async () => {
      form.requestSubmit();
    });
    expect(host.textContent).toContain(success);
    expect(host.textContent).not.toContain("couldn’t send");
  });

  it("shows an error for a honeypot flag, a bare 200, and a too-fast rejection", async () => {
    const cases = [
      new Response(JSON.stringify({ ok: true, honeypot: true }), { status: 200 }),
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
      new Response(JSON.stringify({ ok: false, reason: "too_fast" }), { status: 422 }),
    ];
    for (const response of cases) {
      document.body.innerHTML = "";
      const { host } = mount();
      vi.stubGlobal("fetch", vi.fn(async () => response));
      const form = host.querySelector("form");
      if (!form) throw new Error("form missing");
      fill(form, Date.now());
      await act(async () => {
        form.requestSubmit();
      });
      expect(host.textContent).toContain("We couldn’t send your request.");
      expect(host.textContent).not.toContain(success);
    }
  });

  it("shows an error when the API rejects the submission", async () => {
    const { host } = mount();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 500 })),
    );
    const form = host.querySelector("form");
    if (!form) throw new Error("form missing");
    fill(form, Date.now() - BOOK_MIN_FILL_MS - 50);
    await act(async () => {
      form.requestSubmit();
    });

    expect(host.textContent).toContain("We couldn’t send your request.");
    expect(host.textContent).toContain("Please try again in a moment.");
    expect(host.textContent).not.toContain(success);
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });
});
