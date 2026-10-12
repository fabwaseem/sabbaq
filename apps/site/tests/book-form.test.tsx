// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DemoRequestForm } from "@/components/form/DemoRequestForm";
import { getFormCopy } from "@/lib/copy";
import { BOOK_MIN_FILL_MS } from "@/lib/form";

const success = "Request received.";

function mount() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(DemoRequestForm, {
        locale: "en",
        form: getFormCopy("en"),
        apiUrl: "http://api.test",
        whatsappNumber: null,
        privacyHref: "/en/privacy",
        pagePath: "/en/book",
      }),
    );
  });
  return { host, root };
}

function setValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

async function fill(host: HTMLElement, startedAt: number) {
  const field = (name: string) => host.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  await act(async () => {
    setValue(field("name")!, "Layla Hassan");
  });
  await act(async () => {
    setValue(field("brokerage")!, "Palm Crest");
  });
  await act(async () => {
    setValue(field("phone")!, "+971501234567");
  });
  await act(async () => {
    host.querySelector<HTMLInputElement>('input[name="teamSize"][value="1-10"]')?.click();
  });
  const started = field("startedAt");
  if (started) started.value = String(startedAt);
}

async function submit(host: HTMLElement) {
  const live = host.querySelector("form");
  if (!live) throw new Error("form missing");
  await act(async () => {
    live.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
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

    const loadedAt = Date.now() - BOOK_MIN_FILL_MS - 50;
    await fill(host, loadedAt);
    await submit(host);
    expect(calls).toHaveLength(1);
    expect(calls[0].startedAt).toBe(loadedAt);
    expect(Date.now() - Number(calls[0].startedAt)).toBeGreaterThan(BOOK_MIN_FILL_MS);
    expect(calls[0].pagePath).toBe("/en/book");
    expect(calls[0].teamSize).toBe("1-10");
    expect(host.textContent).toContain(success);
    expect(host.textContent).not.toContain("couldn’t send");
  });

  it("shows success when the phone was already received", async () => {
    const { host } = mount();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: true, duplicate: true }), { status: 200 })),
    );
    await fill(host, Date.now() - BOOK_MIN_FILL_MS - 50);
    await submit(host);
    expect(host.textContent).toContain(success);
    expect(host.textContent).not.toContain("couldn’t send");
  });

  it("shows an error when saved is false and the request is not a duplicate", async () => {
    const cases = [
      new Response(JSON.stringify({ ok: true, duplicate: false, saved: false }), { status: 200 }),
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    ];
    for (const response of cases) {
      document.body.innerHTML = "";
      const { host } = mount();
      vi.stubGlobal("fetch", vi.fn(async () => response));
      await fill(host, Date.now());
      await submit(host);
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
    await fill(host, Date.now() - BOOK_MIN_FILL_MS - 50);
    await submit(host);

    expect(host.textContent).toContain("We couldn’t send your request.");
    expect(host.textContent).toContain("Please try again in a moment.");
    expect(host.textContent).not.toContain(success);
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });
});
