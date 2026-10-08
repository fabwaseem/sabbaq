import { afterEach, describe, expect, it } from "vitest";
import { SlaScheduler } from "../src/sla.scheduler";
import type { DeskService } from "../src/desk.service";

const previous = process.env.SCHEDULER_ENABLED;

afterEach(() => {
  if (previous === undefined) delete process.env.SCHEDULER_ENABLED;
  else process.env.SCHEDULER_ENABLED = previous;
});

describe("SCHEDULER_ENABLED", () => {
  it("does not start the SLA or token-health interval when the flag is false", () => {
    process.env.SCHEDULER_ENABLED = "false";
    const calls: string[] = [];
    const scheduler = schedulerOf(calls);
    const original = global.setInterval;
    let scheduled = 0;
    global.setInterval = ((handler: TimerHandler, timeout?: number) => {
      scheduled += 1;
      return original(handler, timeout);
    }) as typeof setInterval;
    try {
      scheduler.onModuleInit();
      expect(scheduled).toBe(0);
      expect(calls).toEqual([]);
    } finally {
      scheduler.onModuleDestroy();
      global.setInterval = original;
    }
  });

  it("starts the interval when the flag is unset", () => {
    delete process.env.SCHEDULER_ENABLED;
    const scheduler = schedulerOf([]);
    const original = global.setInterval;
    let scheduled = 0;
    global.setInterval = ((handler: TimerHandler, timeout?: number) => {
      scheduled += 1;
      return original(handler, timeout);
    }) as typeof setInterval;
    try {
      scheduler.onModuleInit();
      expect(scheduled).toBe(1);
    } finally {
      scheduler.onModuleDestroy();
      global.setInterval = original;
    }
  });
});

function schedulerOf(calls: string[]) {
  return new SlaScheduler({
    runSlaCheck: async () => {
      calls.push("sla");
      return { alerts: 0 };
    },
    runTokenHealth: async () => {
      calls.push("token");
    },
  } as unknown as DeskService);
}
