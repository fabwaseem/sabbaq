import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { AdminMailController, previewLifecycle } from "../src/modules/admin/mail-admin.controller";

describe("admin mail preview", () => {
  it("renders an Arabic trial subject without writing mail or calling Resend", async () => {
    const source = readFileSync(new URL("../src/modules/admin/mail-admin.controller.ts", import.meta.url), "utf8");
    expect(source).not.toContain("deliverAuthMail");
    expect(source).not.toContain("resend");
    expect(previewLifecycle("trial_3d", "ar").subject).toContain("خلال 3 أيام");
    let inserts = 0;
    const controller = new AdminMailController({
      mailLog: {
        create: async () => {
          inserts += 1;
          return {};
        },
        findMany: async () => [],
      },
    } as never);
    const preview = controller.preview("trial_3d", "ar");
    expect(preview.subject).toBe(previewLifecycle("trial_3d", "ar").subject);
    expect(inserts).toBe(0);
  });
});
