import { afterEach, describe, expect, it } from "vitest";
import { META_ERROR, terminalMetaCode, WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("terminal Meta errors", () => {
  it("does not retry 131047, 131049, or a paused template", async () => {
    expect(terminalMetaCode(META_ERROR.OUTSIDE_WINDOW)).toBe(true);
    expect(terminalMetaCode(META_ERROR.HEALTHY_ECOSYSTEM)).toBe(true);
    expect(terminalMetaCode(META_ERROR.TEMPLATE_PAUSED)).toBe(true);
    expect(terminalMetaCode(META_ERROR.TEMPLATE_DISABLED)).toBe(true);
    expect(terminalMetaCode(500)).toBe(false);

    for (const code of [META_ERROR.OUTSIDE_WINDOW, META_ERROR.HEALTHY_ECOSYSTEM, META_ERROR.TEMPLATE_PAUSED]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        return new Response(JSON.stringify({ error: { code, message: "rejected" } }), { status: 400 });
      };
      const whatsapp = new WhatsAppService();
      await expect(
        whatsapp.sendTemplate(
          { brokerageId: `line-${code}`, phoneNumberId: "pn", accessToken: "token", label: "line" },
          "+971500000000",
          "lead_followup_v2",
          "en",
          ["Amina Al Farsi"],
        ),
      ).rejects.toThrow(/rejected/);
      expect(calls).toBe(1);
    }
  });
});
