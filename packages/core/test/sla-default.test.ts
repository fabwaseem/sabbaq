import { describe, expect, it } from "vitest";
import { DEFAULT_SLA_MINUTES } from "../src/leads/sla";
import { handleTurn } from "../src/assistant/engine";
import { emptyState } from "../src/shared/types";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/shared/seed";

describe("default SLA", () => {
  it("is 5 minutes when a turn does not pass one", () => {
    expect(DEFAULT_SLA_MINUTES).toBe(5);
    const turned = handleTurn({
      state: emptyState(),
      input: { text: "AGENT" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Meridian Properties",
      leadPhone: "+971551000001",
      pauseOnHandoff: true,
    });
    expect(turned.result.lead[0]?.text).toContain("within 5 minutes");
  });
});
