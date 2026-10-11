import { HttpException, HttpStatus } from "@nestjs/common";
import { PLAN_LIMITS, TRIAL_KNOWLEDGE_CAPS, knowledgeCapsFor, planLimits, productMode, workspacePlanLimits, type WorkspacePlan } from "@sabbaq/core";

/** Starter's and the trial's agent count. */
export const TRIAL_AGENT_CAP = PLAN_LIMITS.trial.agents ?? 5;

/** Active agents the workspace's plan allows, or null for no cap (the sales demo, Scale, Enterprise, a founding trial). */
export function agentCap(
  plan?: unknown,
  workspace?: { founding?: boolean | null; billingStatus?: string | null },
): number | null {
  if (!productMode()) return null;
  return workspacePlanLimits({ plan, founding: workspace?.founding, billingStatus: workspace?.billingStatus }).agents;
}

export function planLimit(limit: number): HttpException {
  return new HttpException(
    { code: "plan_limit", field: "agents", limit, message: `Your plan allows ${limit} active agents` },
    HttpStatus.PAYMENT_REQUIRED,
  );
}

/** WhatsApp numbers per plan (doc 04). Trial, Starter and Growth get one; Scale gets three. */
export const WHATSAPP_NUMBER_CAPS = {
  trial: PLAN_LIMITS.trial.numbers,
  starter: PLAN_LIMITS.starter.numbers,
  growth: PLAN_LIMITS.growth.numbers,
  scale: PLAN_LIMITS.scale.numbers,
} as const;

/** An unknown or missing plan is treated as the trial. A workspace on trial is always one number. */
export function whatsappNumberCap(
  plan: unknown,
  workspace?: { founding?: boolean | null; billingStatus?: string | null },
): number {
  if (!workspace) return planLimits(plan).numbers;
  return workspacePlanLimits({ plan, founding: workspace.founding, billingStatus: workspace.billingStatus }).numbers;
}

/** Trial knowledge caps from doc 06. Cost caps, not on the pricing page. */
export const TRIAL_KNOWLEDGE_SOURCE_CAP = TRIAL_KNOWLEDGE_CAPS.sources;
export const TRIAL_KNOWLEDGE_CHUNK_CAP = TRIAL_KNOWLEDGE_CAPS.chunks;
/** File pages extracted across all uploads. */
export const TRIAL_FILE_PAGE_CAP = TRIAL_KNOWLEDGE_CAPS.filePages;
/** Website pages crawled per crawl. Over it the crawl stops with a warning, not an error. */
export const TRIAL_CRAWL_PAGE_CAP = TRIAL_KNOWLEDGE_CAPS.crawlPages;

/**
 * Caps for this workspace. Outside product mode there is no cap.
 * A missing workspace is the trial, so a lookup that finds nothing never opens the paid caps.
 */
export function knowledgeCaps(
  workspace?: Pick<WorkspacePlan, "plan" | "founding" | "billingStatus"> | null,
): { sources: number; chunks: number; filePages: number; crawlPages: number } | null {
  if (!productMode()) return null;
  if (!workspace) {
    return { sources: TRIAL_KNOWLEDGE_SOURCE_CAP, chunks: TRIAL_KNOWLEDGE_CHUNK_CAP, filePages: TRIAL_FILE_PAGE_CAP, crawlPages: TRIAL_CRAWL_PAGE_CAP };
  }
  return knowledgeCapsFor(workspace);
}

const KNOWLEDGE_LIMIT_NOUN = { sources: "knowledge sources", chunks: "knowledge chunks", filePages: "file pages" } as const;

export function knowledgeLimit(field: "sources" | "chunks" | "filePages", limit: number): HttpException {
  return new HttpException(
    { code: "plan_limit", field, limit, message: `Your plan allows ${limit} ${KNOWLEDGE_LIMIT_NOUN[field]}` },
    HttpStatus.PAYMENT_REQUIRED,
  );
}
