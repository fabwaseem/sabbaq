import { describe, expect, it } from "vitest";
import { fabricatedLinkIssues } from "../src/assistant/reply-guards";
import { resolveReplyLanguage, shouldPersistLanguage } from "../src/leads/conversation-language";
import { assistantPaused, leadTurnReachesAssistant } from "../src/leads/handoff-policy";
import { serviceWindowIsOpen, SERVICE_WINDOW_MS } from "../src/leads/service-window";
import { tokenDaysLeft, tokenExpiresAt, tokenExpiryStatus, BUSINESS_TOKEN_TTL_MS } from "../src/messaging/token-expiry";
import {
  applyAgentEcho,
  echoTimestamp,
  historyAffectsLiveClocks,
  parseCloudWebhook,
} from "../src/messaging/coexistence";
import { runLeadTool } from "../src/assistant/tools";
import { DEMO_BUSINESS_HOURS, VIEWING_SLOTS } from "../src/listings/slots";
import { emptyQualification } from "../src/shared/types";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/shared/seed";
import { handleTurn } from "../src/assistant/engine";
import { emptyState } from "../src/shared/types";
import { replyIsSafe } from "../src/messaging/copy";

describe("reply guards", () => {
  it("rejects a bracketed placeholder that pretends to be a link", () => {
    const issues = fabricatedLinkIssues("Here is your brochure: [Listing Link]");
    expect(issues.length).toBe(1);
    expect(replyIsSafe("See [Invoice Link]", { allowedAmounts: [], viewingConfirmed: false })).toBe(false);
  });

  it("allows a real URL and ordinary brackets", () => {
    expect(fabricatedLinkIssues("Details are in the chat. [JVC]")).toEqual([]);
    expect(fabricatedLinkIssues("Open [brochure](https://example.com/jvc)")).toEqual([]);
  });
});

describe("conversation language", () => {
  it("does not let a short borrowed word switch an established language", () => {
    const resolved = resolveReplyLanguage({ established: "ar", detected: "en", text: "Yes" });
    expect(resolved).toBe("ar");
    expect(shouldPersistLanguage("ar", resolved)).toBe(false);
  });

  it("switches on a real sentence", () => {
    const resolved = resolveReplyLanguage({
      established: "en",
      detected: "ar",
      text: "ميزانيتي حوالي مليون ونص",
    });
    expect(resolved).toBe("ar");
    expect(shouldPersistLanguage("en", resolved)).toBe(true);
  });

  it("keeps Arabic when the slot title is only a button", () => {
    const state = emptyState("ar");
    state.handoffSent = true;
    state.status = "handed_off";
    state.agentName = "Layla Hassan";
    const turned = handleTurn({
      state,
      input: { text: "Tomorrow 10:00", selectionId: "slot:tomorrow_10" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Meridian Properties",
      leadPhone: "+971551000001",
    });
    expect(turned.result.state.language).toBe("ar");
  });
});

describe("handoff policy", () => {
  it("pauses the assistant after handoff and still accepts a slot tap", () => {
    expect(assistantPaused(true)).toBe(true);
    expect(leadTurnReachesAssistant(true, null)).toBe(false);
    expect(leadTurnReachesAssistant(true, "slot:tomorrow_10")).toBe(true);
    expect(leadTurnReachesAssistant(false, null)).toBe(true);
  });
});

describe("service window", () => {
  it("is open just after an inbound and closed a day later", () => {
    const now = Date.parse("2026-10-07T12:00:00Z");
    expect(serviceWindowIsOpen(new Date(now - 60_000), now)).toBe(true);
    expect(serviceWindowIsOpen(new Date(now - SERVICE_WINDOW_MS), now)).toBe(false);
    expect(serviceWindowIsOpen(null, now)).toBe(false);
    const at2359 = new Date(now - (23 * 60 + 59) * 60_000);
    const at2401 = new Date(now - (24 * 60 + 1) * 60_000);
    const beforeSafety = new Date(now - (SERVICE_WINDOW_MS - 5 * 60_000 - 60_000));
    expect(serviceWindowIsOpen(at2359, now)).toBe(false);
    expect(serviceWindowIsOpen(at2401, now)).toBe(false);
    expect(serviceWindowIsOpen(beforeSafety, now)).toBe(true);
  });
});

describe("token expiry", () => {
  it("records a 60-day lifetime and warns inside 14 days", () => {
    const from = new Date("2026-10-07T00:00:00Z");
    const expires = tokenExpiresAt(from);
    expect(expires.getTime() - from.getTime()).toBe(BUSINESS_TOKEN_TTL_MS);
    expect(tokenExpiryStatus(expires, from)).toBe("ok");
    expect(tokenExpiryStatus(expires, new Date(expires.getTime() - 10 * 24 * 60 * 60 * 1000))).toBe("expiring");
    expect(tokenExpiryStatus(expires, new Date(expires.getTime() + 1000))).toBe("expired");
    expect(tokenDaysLeft(expires, from)).toBe(60);
    expect(tokenExpiryStatus(null)).toBe("missing");
  });
});

describe("coexistence webhooks", () => {
  const phoneNumberId = "109876543210";

  it("parses an agent echo and counts it as first reply and SLA pickup", () => {
    const events = parseCloudWebhook({
      entry: [
        {
          changes: [
            {
              field: "smb_message_echoes",
              value: {
                metadata: { phone_number_id: phoneNumberId },
                message_echoes: [
                  {
                    from: "971500000001",
                    to: "971551000001",
                    id: "wamid.echo.1",
                    timestamp: "1760000000",
                    type: "text",
                    text: { body: "I'll take this one." },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "echo",
      to: "971551000001",
      waMessageId: "wamid.echo.1",
      text: "I'll take this one.",
    });
    const at = echoTimestamp("1760000000");
    const applied = applyAgentEcho({ firstReplyAt: null, agentAckAt: null }, at);
    expect(applied.countedFirstReply).toBe(true);
    expect(applied.countedSlaPickup).toBe(true);
    expect(applied.firstReplyAt).toEqual(at);
    expect(applied.agentAckAt).toEqual(at);
    const again = applyAgentEcho(applied, new Date(at.getTime() + 60_000));
    expect(again.countedFirstReply).toBe(false);
    expect(again.countedSlaPickup).toBe(false);
    expect(again.firstReplyAt).toEqual(at);
  });

  it("stores history without moving live clocks and skips duplicate ids at the parse layer", () => {
    const events = parseCloudWebhook({
      entry: [
        {
          changes: [
            {
              field: "history",
              value: {
                metadata: { phone_number_id: phoneNumberId },
                history: [
                  {
                    threads: [
                      {
                        id: "971551000001",
                        messages: [
                          {
                            from: "971551000001",
                            id: "wamid.hist.1",
                            timestamp: "1750000000",
                            type: "text",
                            text: { body: "Is the JVC flat still there?" },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events[0]).toMatchObject({ kind: "history" });
    if (events[0].kind !== "history") return;
    expect(events[0].messages[0].waMessageId).toBe("wamid.hist.1");
    expect(events[0].messages[0].customerPhone).toBe("971551000001");
    expect(historyAffectsLiveClocks()).toBe(false);
  });

  it("reads contact names from smb_app_state_sync", () => {
    const events = parseCloudWebhook({
      entry: [
        {
          changes: [
            {
              field: "smb_app_state_sync",
              value: {
                metadata: { phone_number_id: phoneNumberId },
                state_sync: [
                  {
                    type: "contact",
                    action: "add",
                    contact: { full_name: "Noor Al Falasi", phone_number: "971551000001" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events[0]).toMatchObject({
      kind: "state_sync",
      contacts: [{ name: "Noor Al Falasi", phone: "971551000001", action: "add" }],
    });
  });

  it("still parses a normal inbound message and a button reply", () => {
    const events = parseCloudWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneNumberId },
                contacts: [{ profile: { name: "Noor" } }],
                messages: [
                  {
                    from: "971551000001",
                    id: "wamid.in.1",
                    timestamp: "1760000100",
                    type: "interactive",
                    interactive: { type: "button_reply", button_reply: { id: "intent:buy", title: "Buy" } },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events[0]).toMatchObject({
      kind: "message",
      selectionId: "intent:buy",
      text: "Buy",
      profileName: "Noor",
    });
  });

  it("reads Meta's opt-out quick-reply payload", () => {
    const events = parseCloudWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneNumberId },
                messages: [
                  {
                    from: "971551000001",
                    id: "wamid.opt.1",
                    timestamp: "1760000100",
                    type: "button",
                    button: { payload: "Stop promotions", text: "Stop promotions" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events[0]).toMatchObject({
      kind: "message",
      text: "Stop promotions",
      buttonPayload: "Stop promotions",
      selectionId: null,
    });
  });
});

describe("lead tools", () => {
  const ctx = {
    qualification: { ...emptyQualification(), intent: "buy" as const, area: "JVC" as const, bedrooms: 2 },
    listings: SEED_LISTINGS,
    agents: SEED_AGENTS,
    rrCursor: 0,
    language: "ar" as const,
    leadPhone: "+971551000001",
    brokerageName: "Meridian Properties",
  };

  it("qualifies, searches listings, routes, offers slots, and hands off without booking", () => {
    const qualified = runLeadTool("qualify", { budgetMaxAed: 1_500_000, financing: "cash" }, ctx);
    expect(qualified.ok).toBe(true);
    const found = runLeadTool("search_listings", {}, ctx);
    expect(found.ok).toBe(true);
    if (found.ok) {
      const listings = found.data.listings as Array<{ ref: string }>;
      expect(listings.length).toBeGreaterThan(0);
      expect(listings.every((row) => row.ref.startsWith("JVC"))).toBe(true);
    }
    const routed = runLeadTool("route_to_agent", {}, ctx);
    expect(routed.ok).toBe(true);
    if (routed.ok) expect(routed.data.agentName).toBe("Layla Hassan");
    delete process.env.PRODUCT_MODE;
    const slots = runLeadTool("offer_viewing_slots", {}, {
      ...ctx,
      slots: {
        now: new Date("2026-10-09T06:00:00Z"),
        hours: DEMO_BUSINESS_HOURS,
        closedDates: { dates: ["2026-10-10"] },
      },
    });
    expect(slots.ok).toBe(true);
    if (slots.ok) {
      expect(slots.data.confirmed).toBe(false);
      const offered = slots.data.slots as Array<{ id: string }>;
      expect(offered.map((slot) => slot.id)).toEqual(VIEWING_SLOTS.map((slot) => slot.id));
    }
    const handoff = runLeadTool("request_handoff", { reason: "negotiate" }, ctx);
    expect(handoff.ok).toBe(true);
    if (handoff.ok) expect(handoff.data.viewingBooked).toBe(false);
    const confirm = runLeadTool("request_handoff", { reason: "viewing_confirm" }, ctx);
    expect(confirm.ok).toBe(false);
  });

  it("offers business-hours slots and skips a holiday in product mode", () => {
    process.env.PRODUCT_MODE = "1";
    try {
      const slots = runLeadTool("offer_viewing_slots", {}, {
        ...ctx,
        slots: {
          now: new Date("2026-10-09T06:00:00Z"),
          timeZone: "Asia/Dubai",
          hours: DEMO_BUSINESS_HOURS,
          closedDates: { dates: ["2026-10-10"] },
        },
      });
      expect(slots.ok).toBe(true);
      if (!slots.ok) return;
      const offered = slots.data.slots as Array<{ id: string }>;
      expect(offered.map((slot) => slot.id)).toEqual(["slot:20261011T0900", "slot:20261012T0900", "slot:20261013T0900"]);
    } finally {
      delete process.env.PRODUCT_MODE;
    }
  });
});
