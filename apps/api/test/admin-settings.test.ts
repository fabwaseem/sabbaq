import { TRIAL_DAYS, isOptOut } from "@sabbaq/core";
import { describe, expect, it } from "vitest";
import { parseSettings, trialLengthDays, workspaceInsertDefaults } from "../src/modules/admin/platform-defaults";

describe("platform defaults", () => {
  it("rejects a disclosure that does not name the assistant", () => {
    expect(parseSettings({ "disclosure.en": "hello there" })).toEqual({ ok: false, error: "disclosure" });
    expect(parseSettings({ "disclosure.en": "You are chatting with an AI assistant" }).ok).toBe(true);
  });

  it("copies sla onto a new workspace and leaves the default off an existing shape", () => {
    expect(workspaceInsertDefaults({ "sla.minutes": "15" }).slaMinutes).toBe(15);
    expect(workspaceInsertDefaults({}).slaMinutes).toBeUndefined();
    expect(workspaceInsertDefaults({ "quiet.start": "08:00", "quiet.end": "17:00" }).businessHours.mon).toEqual({ open: "08:00", close: "17:00" });
  });

  it("uses 7 days on every plan, even when an old founding length is stored", () => {
    expect(trialLengthDays({ founding: false, foundingDays: "30" })).toBe(TRIAL_DAYS);
    expect(trialLengthDays({ founding: true, foundingDays: "30" })).toBe(TRIAL_DAYS);
    expect(trialLengthDays({ founding: false, standard: "14" })).toBe(TRIAL_DAYS);
    expect(TRIAL_DAYS).toBe(7);
  });

  it("still treats STOP as opt-out when extra keywords are saved", () => {
    expect(isOptOut("STOP", ["pause"])).toBe(true);
    expect(isOptOut("pause", ["pause"])).toBe(true);
    expect(isOptOut("hello", ["pause"])).toBe(false);
  });
});
