import { describe, expect, it } from "vitest";
import { Analytics, analyticsProperties } from "../src/modules/common/analytics";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { withWorkspace } from "../src/modules/workspace/workspace-scope";

const PII_FIXTURE = {
  email: "owner@north.test",
  ownerEmail: "owner@north.test",
  phone: "+971501234567",
  managerPhone: "+971501234567",
  whatsappNumber: "+971501234567",
  name: "Hana",
  agentName: "Hana",
  messageText: "Is it still available?",
  note: "owner@north.test",
  contact: "+971501234567",
  greeting: "Hello there",
  code: "area_required",
  rows: 12,
  missingPermits: 2,
  ok: true,
  mode: "shadow",
  missing: ["approver_phone", "owner@north.test", "+971501234567", 4],
  nested: { email: "owner@north.test" },
  infinite: Number.POSITIVE_INFINITY,
};

describe("analytics properties", () => {
  it("keep counts and codes and drop anything that could be a person's data", () => {
    const kept = analyticsProperties(PII_FIXTURE);
    expect(kept).toEqual({ code: "area_required", rows: 12, missingPermits: 2, ok: true, mode: "shadow", missing: ["approver_phone"] });
    for (const key of Object.keys(kept)) expect(key).not.toMatch(/mail|phone|name|text|message/i);
    expect(JSON.stringify(kept)).not.toMatch(/@|\+971/);
  });

  it("ignore non-objects", () => {
    expect(analyticsProperties(null)).toEqual({});
    expect(analyticsProperties(undefined)).toEqual({});
    expect(analyticsProperties(["a"] as unknown as Record<string, unknown>)).toEqual({});
  });
});

describe("analytics track", () => {
  function store(fail = false) {
    const rows: Array<Record<string, unknown>> = [];
    const prisma = {
      analyticsEvent: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (fail) throw new Error("db down");
          rows.push(data);
          return data;
        },
      },
    } as unknown as PrismaService;
    return { rows, prisma };
  }

  it("writes one sanitised row", async () => {
    const { rows, prisma } = store();
    await new Analytics(prisma).track("ws-1", "onboarding_step_failed", { step: "profile", properties: { code: "area_required", email: "a@b.co" } });
    expect(rows).toEqual([{ workspaceId: "ws-1", name: "onboarding_step_failed", step: "profile", properties: { code: "area_required" } }]);
  });

  it("never rejects: a failed insert, an unknown name, or another workspace's scope all resolve", async () => {
    await expect(new Analytics(store(true).prisma).track("ws-1", "onboarding_step_completed")).resolves.toBeUndefined();
    const { rows, prisma } = store();
    await expect(new Analytics(prisma).track("ws-1", "made_up" as never)).resolves.toBeUndefined();
    await expect(new Analytics(prisma).track("", "onboarding_step_completed")).resolves.toBeUndefined();
    await withWorkspace("ws-2", async () => {
      await expect(new Analytics(prisma).track("ws-1", "onboarding_step_completed")).resolves.toBeUndefined();
    });
    expect(rows).toEqual([]);
  });

  it("drops a step that is not a code", async () => {
    const { rows, prisma } = store();
    await new Analytics(prisma).track("ws-1", "onboarding_step_viewed", { step: "owner@north.test" });
    expect(rows[0]).toMatchObject({ step: null });
  });
});
