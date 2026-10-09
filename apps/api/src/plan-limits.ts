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
