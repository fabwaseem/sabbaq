import { Logger } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client";
import type { PrismaService } from "./prisma.service";
import { withWorkspace } from "../workspace/workspace-scope";

export const ANALYTICS_EVENTS = [
  "onboarding_step_viewed",
  "onboarding_step_completed",
  "onboarding_step_skipped",
  "onboarding_step_failed",
  "onboarding_golive_blocked",
] as const;

export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

export type AnalyticsValue = number | boolean | string | string[];

/** Keys that could carry a person's data are dropped even when the value looks harmless. */
const PII_KEY = /(e-?mail|phone|mobile|whatsapp|name|text|message|body|address|token|password|url)/i;
/** Codes, step ids, and modes. Anything with a space, `@` or `+`, or that starts with a digit, is not a code. */
const CODE = /^[a-z][a-z0-9_.:-]{0,63}$/i;
const MAX_KEYS = 20;
const MAX_LIST = 20;

/** Counts and codes only. Unknown shapes are dropped, never stored. */
export function analyticsProperties(input: Record<string, unknown> | null | undefined): Record<string, AnalyticsValue> {
  const out: Record<string, AnalyticsValue> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input)) {
    if (Object.keys(out).length >= MAX_KEYS) break;
    if (!CODE.test(key) || PII_KEY.test(key)) continue;
    if (typeof value === "number") {
      if (Number.isFinite(value)) out[key] = value;
    } else if (typeof value === "boolean") {
      out[key] = value;
    } else if (typeof value === "string") {
      if (CODE.test(value)) out[key] = value;
    } else if (Array.isArray(value)) {
      out[key] = value.filter((item): item is string => typeof item === "string" && CODE.test(item)).slice(0, MAX_LIST);
    }
  }
  return out;
}

export interface AnalyticsInput {
  step?: string | null;
  properties?: Record<string, unknown> | null;
}

/**
 * Append-only product events. `track` never throws and never rejects: a lost row must not fail
 * the request that caused it.
 */
export class Analytics {
  private readonly log = new Logger(Analytics.name);

  constructor(private readonly prisma: PrismaService) {}

  async track(workspaceId: string, name: AnalyticsEventName, input: AnalyticsInput = {}): Promise<void> {
    try {
      if (!workspaceId || !(ANALYTICS_EVENTS as readonly string[]).includes(name)) return;
      const step = typeof input.step === "string" && CODE.test(input.step) ? input.step : null;
      const properties = analyticsProperties(input.properties) as Prisma.InputJsonObject;
      await withWorkspace(workspaceId, async () => await this.prisma.analyticsEvent.create({ data: { workspaceId, name, step, properties } }));
    } catch (error) {
      this.log.warn(`Analytics ${name} failed for workspace ${workspaceId}: ${error instanceof Error ? error.message : "error"}`);
    }
  }
}
