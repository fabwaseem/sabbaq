import { describe, expect, it } from "vitest";
import { parseYouTubeId } from "@/lib/youtube";
import { heroView } from "@/lib/hero";
import { buildPayload, demoRequestAccepted, demoRequestSaved, validateBrokerage, validateName, validateTeam } from "@/lib/form";
import { parseAePhone } from "@/lib/phone";
import { waLink } from "@/lib/wa";
import { parseRich } from "@/components/Rich";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

describe("youtube", () => {
  it("parses the supported URL shapes", () => {
    expect(parseYouTubeId("https://youtu.be/4TG__7X-3-k")).toBe("4TG__7X-3-k");
    expect(parseYouTubeId("https://www.youtube.com/watch?v=4TG__7X-3-k")).toBe("4TG__7X-3-k");
    expect(parseYouTubeId("https://www.youtube.com/embed/4TG__7X-3-k")).toBe("4TG__7X-3-k");
    expect(parseYouTubeId("https://www.youtube.com/shorts/4TG__7X-3-k")).toBe("4TG__7X-3-k");
    expect(parseYouTubeId("https://example.com/watch?v=4TG__7X-3-k")).toBeNull();
    expect(parseYouTubeId("https://youtu.be/short")).toBeNull();
    expect(parseYouTubeId("")).toBeNull();
  });
});

describe("hero timeline", () => {
  it("shows the typing pill before the first reply and the final state without motion", () => {
    expect(heroView(400, true).typing).toBe(true);
    expect(heroView(400, true).ai1).toBe(false);
    expect(heroView(1450, true).ai1).toBe(true);
    expect(heroView(1450, true).tick1).toBe(false);
    expect(heroView(1750, true).float1).toBe(true);
    expect(heroView(1750, true).tick1).toBe(true);
    expect(heroView(5300, true).float2).toBe(true);
    expect(heroView(0, false).ai2).toBe(true);
    expect(heroView(0, false).typing).toBe(false);
  });
});

describe("form payload", () => {
  it("sends the site names and the PR-A aliases", () => {
    const body = buildPayload({
      name: "Layla Hassan",
      brokerage: "Palm Crest",
      phoneE164: "+971501234567",
      teamSize: "11-30",
      leadVolume: "300-800",
      locale: "en",
      honeypot: "",
      startedAt: 1_000,
      pagePath: "/en",
      now: 5_000,
    });
    expect(body).toMatchObject({
      name: "Layla Hassan",
      brokerage: "Palm Crest",
      whatsapp: "+971501234567",
      phone: "+971501234567",
      agents: "11-30",
      teamSize: "11-30",
      leadVolume: "300-800",
      locale: "en",
      honeypot: "",
      website: "",
      startedAt: 1_000,
      elapsedMs: 4_000,
      pagePath: "/en",
    });
    expect(validateName("")).toBe("e_name");
    expect(validateName("A")).toBe("e_name_short");
    expect(validateBrokerage("")).toBe("e_brok");
    expect(validateTeam("")).toBe("e_team");
    expect(validateTeam("1-10")).toBeNull();
    expect(demoRequestAccepted(201, { ok: true, saved: true })).toBe(true);
    expect(demoRequestAccepted(200, { ok: true, duplicate: true })).toBe(true);
    expect(demoRequestSaved(201, { ok: true, saved: true })).toBe(true);
    expect(demoRequestSaved(200, { ok: true, duplicate: true })).toBe(false);
    expect(demoRequestAccepted(200, { ok: true, duplicate: false, saved: false })).toBe(false);
    expect(demoRequestAccepted(200, { ok: true })).toBe(false);
    expect(demoRequestAccepted(422, { ok: false, reason: "too_fast" })).toBe(false);
  });

  it("normalises a UAE mobile number", async () => {
    const parsed = await parseAePhone("050 123 4567");
    expect(parsed?.e164).toBe("+971501234567");
    expect(await parseAePhone("123")).toBeNull();
  });
});

describe("links and rich text", () => {
  it("hides WhatsApp when unset and drops unsafe markup", () => {
    expect(waLink(null)).toBeNull();
    expect(waLink("971501234567", "PILOT")).toBe("https://wa.me/971501234567?text=PILOT");
    const html = renderToStaticMarkup(createElement("div", null, parseRich('Hello <b>there</b> <a href="javascript:alert(1)">x</a> <a href="https://optif.ai/learn">ok</a>')));
    expect(html).toContain("<b>there</b>");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("https://optif.ai/learn");
    const mailed = renderToStaticMarkup(
      createElement("div", null, parseRich('Email <a href="mailto:hello@getsabbaq.com">hello@getsabbaq.com</a> or hello@getsabbaq.com')),
    );
    expect(mailed).toContain("<!--email_off-->");
    expect(mailed).toContain('href="mailto:hello@getsabbaq.com"');
    expect(mailed.match(/mailto:hello@getsabbaq.com/g)).toHaveLength(2);
    const soon = renderToStaticMarkup(createElement("div", null, parseRich('Numbers <span class="soon">coming soon</span>')));
    expect(soon).toContain('class="soon"');
    expect(soon).toContain("coming soon");
  });
});
