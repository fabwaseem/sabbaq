import { HttpException, HttpStatus } from "@nestjs/common";
import { productMode } from "@sabbaq/core";

/** Starter's agent count. Applies during the trial, which is every product workspace until billing ships. */
export const TRIAL_AGENT_CAP = 5;

/** Active agents a workspace may have, or null for no cap (the sales demo). */
export function agentCap(): number | null {
  return productMode() ? TRIAL_AGENT_CAP : null;
}

export function planLimit(limit: number): HttpException {
  return new HttpException(
    { code: "plan_limit", field: "agents", limit, message: `Your plan allows ${limit} active agents` },
    HttpStatus.PAYMENT_REQUIRED,
  );
}

/** WhatsApp numbers per plan (doc 04). Trial, Starter and Growth get one; Scale gets three. */
export const WHATSAPP_NUMBER_CAPS = { trial: 1, starter: 1, growth: 1, scale: 3 } as const;

/** An unknown or missing plan is treated as the trial. */
export function whatsappNumberCap(plan: unknown): number {
  const key = typeof plan === "string" ? plan.trim().toLowerCase() : "";
  return Object.hasOwn(WHATSAPP_NUMBER_CAPS, key) ? WHATSAPP_NUMBER_CAPS[key as keyof typeof WHATSAPP_NUMBER_CAPS] : WHATSAPP_NUMBER_CAPS.trial;
}

/** Trial knowledge caps from doc 06. Cost caps, not on the pricing page. */
export const TRIAL_KNOWLEDGE_SOURCE_CAP = 10;
export const TRIAL_KNOWLEDGE_CHUNK_CAP = 500;
/** File pages extracted across all uploads. */
export const TRIAL_FILE_PAGE_CAP = 20;
/** Website pages crawled per crawl. Over it the crawl stops with a warning, not an error. */
export const TRIAL_CRAWL_PAGE_CAP = 20;

export function knowledgeCaps(): { sources: number; chunks: number; filePages: number; crawlPages: number } | null {
  return productMode()
    ? { sources: TRIAL_KNOWLEDGE_SOURCE_CAP, chunks: TRIAL_KNOWLEDGE_CHUNK_CAP, filePages: TRIAL_FILE_PAGE_CAP, crawlPages: TRIAL_CRAWL_PAGE_CAP }
    : null;
}

const KNOWLEDGE_LIMIT_NOUN = { sources: "knowledge sources", chunks: "knowledge chunks", filePages: "file pages" } as const;

export function knowledgeLimit(field: "sources" | "chunks" | "filePages", limit: number): HttpException {
  return new HttpException(
    { code: "plan_limit", field, limit, message: `Your plan allows ${limit} ${KNOWLEDGE_LIMIT_NOUN[field]}` },
    HttpStatus.PAYMENT_REQUIRED,
  );
}
