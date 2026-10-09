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

/** Trial knowledge caps from doc 06. Cost caps, not on the pricing page. */
export const TRIAL_KNOWLEDGE_SOURCE_CAP = 10;
export const TRIAL_KNOWLEDGE_CHUNK_CAP = 500;

export function knowledgeCaps(): { sources: number; chunks: number } | null {
  return productMode() ? { sources: TRIAL_KNOWLEDGE_SOURCE_CAP, chunks: TRIAL_KNOWLEDGE_CHUNK_CAP } : null;
}

export function knowledgeLimit(field: "sources" | "chunks", limit: number): HttpException {
  return new HttpException({ code: "plan_limit", field, limit, message: `Your plan allows ${limit} knowledge ${field}` }, HttpStatus.PAYMENT_REQUIRED);
}
