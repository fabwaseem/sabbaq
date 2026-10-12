import { ConflictException } from "@nestjs/common";
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { AdminAnnounceController } from "../src/modules/admin/announce.controller";
import { activeAnnouncement, announcementsOverlap } from "../src/modules/admin/announce";

describe("announcements", () => {
  it("rejects an overlap and hides a banner after it ends", async () => {
    const now = new Date("2026-10-10T00:00:00.000Z");
    const first = { locale: "all", startsAt: new Date("2026-10-09T00:00:00.000Z"), endsAt: new Date("2026-10-12T00:00:00.000Z"), body: "live" };
    const second = { locale: "en", startsAt: new Date("2026-10-11T00:00:00.000Z"), endsAt: new Date("2026-10-13T00:00:00.000Z") };
    expect(announcementsOverlap(first, second)).toBe(true);
    expect(activeAnnouncement([first], new Date("2026-10-13T00:00:00.000Z"), "en")).toBeNull();
    expect(activeAnnouncement([first], now, "en")?.body).toBe("live");
    const controller = new AdminAnnounceController(
      { announcement: { findMany: async () => [first], create: async () => ({ id: "ann_1" }) } } as never,
      { record: async () => undefined } as never,
    );
    await expect(
      controller.create({ adminActor: { email: "ops@getsabbaq.com" } } as never, {
        body: "next",
        locale: "en",
        startsAt: "2026-10-11T00:00:00.000Z",
        endsAt: "2026-10-13T00:00:00.000Z",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    const admin = readFileSync(new URL("../../admin/src/proxy.ts", import.meta.url), "utf8");
    expect(admin).not.toContain("maintenance");
  });
});
