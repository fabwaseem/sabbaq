import { readFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});
const revalidatePath = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirect(url),
}));
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePath(...args),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "session-token" }) }),
  headers: async () => ({ get: () => "ops@getsabbaq.com" }),
}));

import { workspaceAction } from "../src/app/(console)/workspaces/[id]/actions";
import { workspaceActionRequest, workspaceFailureNotice } from "../src/app/(console)/workspaces/[id]/action-request";

const ORIGIN = "http://api.internal:3001";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe("workspace action requests", () => {
  beforeEach(() => {
    process.env.API_URL = ORIGIN;
    process.env.ADMIN_API_KEY = "k".repeat(32);
    redirect.mockClear();
    revalidatePath.mockClear();
    vi.unstubAllGlobals();
  });

  it("builds a path and body for every workspace button", () => {
    const cases: Array<{ fields: Record<string, string>; body: Record<string, string | number> }> = [
      { fields: { id: "ws 1", action: "founding", founding: "true" }, body: { founding: "true" } },
      { fields: { id: "ws 1", action: "founding", founding: "false" }, body: { founding: "false" } },
      { fields: { id: "ws 1", action: "suspend" }, body: {} },
      { fields: { id: "ws 1", action: "resume" }, body: {} },
      { fields: { id: "ws 1", action: "onboarding/reset", step: "whatsapp" }, body: { step: "whatsapp" } },
      { fields: { id: "ws 1", action: "templates/sync" }, body: {} },
      { fields: { id: "ws 1", action: "token-reminder/reset" }, body: {} },
      { fields: { id: "ws 1", action: "mode", mode: "shadow" }, body: { mode: "shadow" } },
      { fields: { id: "ws 1", action: "mode", mode: "live" }, body: { mode: "live" } },
    ];
    for (const item of cases) {
      const request = workspaceActionRequest(ORIGIN, form(item.fields));
      expect(request?.url).toBe(`${ORIGIN}/v1/admin/workspaces/${encodeURIComponent("ws 1")}/${item.fields.action}`);
      expect(request?.body).toEqual(item.body);
    }
    expect(workspaceActionRequest(ORIGIN, form({ id: "ws 1", step: "whatsapp" }))).toBeNull();
  });

  it("posts each action to the API and shows a refused checklist on the page", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: { body?: string }) => {
        calls.push({ url, body: String(init.body) });
        if (url.endsWith("/mode")) {
          return { ok: false, status: 400, json: async () => ({ ok: false, error: "golive_blocked", missing: ["whatsapp", "agent"] }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }),
    );
    const actions = ["founding", "suspend", "resume", "onboarding/reset", "templates/sync", "token-reminder/reset", "mode"];
    for (const action of actions) {
      const fields: Record<string, string> = { id: "ws_1", action };
      if (action === "founding") fields.founding = "true";
      if (action === "onboarding/reset") fields.step = "whatsapp";
      if (action === "mode") fields.mode = "shadow";
      if (action === "mode") {
        await expect(workspaceAction(form({ ...fields, mode: "live" }))).rejects.toThrow(/REDIRECT/);
      } else {
        await workspaceAction(form(fields));
      }
    }
    expect(calls.map((call) => call.url)).toEqual([
      `${ORIGIN}/v1/admin/workspaces/ws_1/founding`,
      `${ORIGIN}/v1/admin/workspaces/ws_1/suspend`,
      `${ORIGIN}/v1/admin/workspaces/ws_1/resume`,
      `${ORIGIN}/v1/admin/workspaces/ws_1/onboarding/reset`,
      `${ORIGIN}/v1/admin/workspaces/ws_1/templates/sync`,
      `${ORIGIN}/v1/admin/workspaces/ws_1/token-reminder/reset`,
      `${ORIGIN}/v1/admin/workspaces/ws_1/mode`,
    ]);
    expect(JSON.parse(calls[0]!.body)).toEqual({ founding: "true" });
    expect(JSON.parse(calls[3]!.body)).toEqual({ step: "whatsapp" });
    expect(JSON.parse(calls[6]!.body)).toEqual({ mode: "live" });
    expect(redirect).toHaveBeenCalledWith("/workspaces/ws_1?notice=golive_blocked%3A%20whatsapp%2C%20agent");
    expect(workspaceFailureNotice({ message: { error: "billing_inactive", missing: ["billing"] } }, 400)).toBe("billing_inactive: billing");
  });

  it("keeps the action in a hidden field, not the button name", () => {
    const page = readFileSync(join(__dirname, "../src/app/(console)/workspaces/[id]/page.tsx"), "utf8");
    expect(page).not.toMatch(/<button[^>]*\sname="action"/);
    expect(page).not.toMatch(/<button[^>]*\sname="founding"/);
    for (const action of ["founding", "suspend", "resume", "onboarding/reset", "templates/sync", "token-reminder/reset", "mode"]) {
      expect(page).toContain(`name="action" value="${action}"`);
    }
    expect(page).toContain('name="founding" value="true"');
    expect(page).toContain('name="founding" value="false"');
    expect(page).toContain('name="mode" value="shadow"');
    expect(page).toContain('name="mode" value="live"');
    expect(page).toContain('name="step" value="whatsapp"');
  });
});
