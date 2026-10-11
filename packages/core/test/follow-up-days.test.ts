import { describe, expect, it } from "vitest";
import { FOLLOW_UP_DEPLOYED_AT, followUpCreatedCutoff, followUpFreeform, planFollowUp, type FollowUpLead } from "../src/leads/follow-up-days";

const HOUR = 60 * 60 * 1000;

function lead(fields: FollowUpLead = {}): FollowUpLead {
  return {
    status: "qualifying",
    firstInboundAt: new Date("2026-10-08T16:00:00Z"),
    firstReplyAt: new Date("2026-10-08T16:05:00Z"),
    lastInboundAt: new Date("2026-10-08T16:00:00Z"),
    ...fields,
  };
}

describe("planFollowUp", () => {
  it("sends a free-form day-1 message 23 hours later, still inside the service window", () => {
    const plan = planFollowUp(lead(), new Date("2026-10-09T15:00:00Z"));
    expect(plan).toEqual({ action: "send", day: 1, delivery: "freeform", claimDays: [1] });
  });

  it("waits through 21:00–08:00 Dubai and uses the template once the window has closed", () => {
    const quietLead = lead({
      firstInboundAt: new Date("2026-10-08T18:30:00Z"),
      firstReplyAt: new Date("2026-10-08T18:35:00Z"),
      lastInboundAt: new Date("2026-10-08T18:30:00Z"),
    });
    expect(planFollowUp(quietLead, new Date("2026-10-09T17:30:00Z"))).toEqual({ action: "wait", day: 1 });
    expect(planFollowUp(quietLead, new Date("2026-10-10T04:00:00Z"))).toEqual({
      action: "send",
      day: 1,
      delivery: "template",
      claimDays: [1],
    });
  });

  it("uses the approved template on days 3 and 7, and only the latest day when several are due", () => {
    const opened = new Date("2026-10-01T05:00:00Z");
    const row = lead({
      firstInboundAt: opened,
      firstReplyAt: new Date(opened.getTime() + 5 * 60 * 1000),
      lastInboundAt: opened,
    });
    expect(planFollowUp(row, new Date("2026-10-04T05:00:00Z"))).toMatchObject({
      action: "send",
      day: 3,
      delivery: "template",
      claimDays: [1, 3],
    });
    expect(planFollowUp(row, new Date("2026-10-08T05:00:00Z"))).toMatchObject({
      action: "send",
      day: 7,
      delivery: "template",
      claimDays: [1, 3, 7],
    });
    const afterDay1 = lead({ followUp1At: new Date("2026-10-09T15:00:00Z") });
    expect(planFollowUp(afterDay1, new Date("2026-10-11T16:00:00Z"))).toMatchObject({
      action: "send",
      day: 3,
      delivery: "template",
      claimDays: [3],
    });
  });

  it("forces the template on day 3 even when a later inbound would still leave the window open", () => {
    const now = new Date("2026-10-11T16:00:00Z");
    const plan = planFollowUp(
      lead({
        firstInboundAt: new Date(now.getTime() - 3 * 24 * HOUR),
        firstReplyAt: new Date(now.getTime() - 30 * 60 * 1000),
        lastInboundAt: new Date(now.getTime() - 2 * HOUR),
        followUp1At: new Date(now.getTime() - 2 * 24 * HOUR),
      }),
      now,
    );
    expect(plan).toMatchObject({ action: "send", day: 3, delivery: "template" });
  });

  it("stops on a later reply, opt-out, handoff, or a closed lead, and skips a finished sequence", () => {
    const now = new Date("2026-10-09T15:00:00Z");
    expect(planFollowUp(lead({ lastInboundAt: new Date("2026-10-08T18:00:00Z") }), now)).toEqual({
      action: "stop",
      reason: "reply",
    });
    expect(planFollowUp(lead({ optedOut: true }), now)).toEqual({ action: "stop", reason: "opt_out" });
    expect(planFollowUp(lead({ humanHeld: true }), now)).toEqual({ action: "stop", reason: "handoff" });
    expect(planFollowUp(lead({ handedOffAt: now }), now)).toEqual({ action: "stop", reason: "handoff" });
    expect(planFollowUp(lead({ status: "handed_off" }), now)).toEqual({ action: "stop", reason: "handoff" });
    expect(planFollowUp(lead({ status: "lost" }), now)).toEqual({ action: "stop", reason: "closed" });
    expect(planFollowUp(lead({ status: "closed" }), now)).toEqual({ action: "stop", reason: "closed" });
    expect(planFollowUp(lead({ followUpsStopped: true }), now)).toEqual({ action: "skip" });
    expect(planFollowUp(lead({ firstInboundAt: null }), now)).toEqual({ action: "skip" });
    expect(
      planFollowUp(
        lead({
          followUp1At: now,
          followUp3At: now,
          followUp7At: now,
        }),
        new Date("2026-10-20T05:00:00Z"),
      ),
    ).toEqual({ action: "skip" });
  });

  it("waits until day 1 is due", () => {
    expect(planFollowUp(lead(), new Date("2026-10-09T14:00:00Z"))).toEqual({ action: "wait", day: 1 });
  });

  it("keeps the later of the deploy time and the last 8 days", () => {
    const deployed = FOLLOW_UP_DEPLOYED_AT;
    expect(followUpCreatedCutoff(new Date("2026-10-12T00:00:00.000Z"), deployed).toISOString()).toBe(deployed.toISOString());
    const later = new Date("2026-10-20T05:00:00.000Z");
    expect(followUpCreatedCutoff(later, deployed).toISOString()).toBe(new Date(later.getTime() - 8 * 24 * HOUR).toISOString());
    expect(followUpCreatedCutoff(later, deployed).getTime()).toBeGreaterThan(deployed.getTime());
  });

  it("writes the day-1 note in English and Arabic", () => {
    expect(followUpFreeform("en", { leadName: "Noura", agentName: "Layla Hassan", listing: "2 bed in Palm Vista Tower" })).toBe(
      "Hello Noura, just checking in. Layla Hassan can continue with 2 bed in Palm Vista Tower whenever you are ready. Reply here if you would like to continue.",
    );
    expect(followUpFreeform("ar", { leadName: "نورة", agentName: "ليلى", listing: "شقة في نخلة" })).toContain("مرحباً نورة");
    expect(followUpFreeform("ar", {})).toContain("نستطيع");
    expect(followUpFreeform("en", {})).not.toMatch(/follow-up/i);
  });
});
