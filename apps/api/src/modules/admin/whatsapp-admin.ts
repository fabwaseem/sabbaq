import { tokenHealth } from "@sabbaq/core";

export function refreshFromGraph(graph: { quality_rating?: string | null; messaging_limit_tier?: string | null; account_mode?: string | null }) {
  return {
    qualityRating: graph.quality_rating ?? null,
    messagingLimitTier: graph.messaging_limit_tier ?? null,
    subscriptionStatus: graph.account_mode ?? null,
  };
}

export function presentNumber(input: {
  id: string;
  displayNumber: string | null;
  tokenExpiresAt: Date | null;
  tokenIsValid: boolean | null;
  tokenInvalid: boolean;
  tokenCheckedAt: Date | null;
  qualityRating: string | null;
  accessTokenEnc?: string | null;
}, unmask: boolean) {
  const phone = input.displayNumber ?? "";
  return {
    id: input.id,
    displayNumber: !phone ? null : unmask ? phone : `••••${phone.replace(/\D/g, "").slice(-4)}`,
    qualityRating: input.qualityRating,
    tokenHealth: tokenHealth({
      connected: true,
      expiresAt: input.tokenExpiresAt,
      isValid: input.tokenInvalid ? false : input.tokenIsValid,
      checkedAt: input.tokenCheckedAt,
    }),
  };
}

export function oneWorkspace(id: string) {
  const value = id.trim();
  if (!value || value.includes(",") || value.includes(" ")) return { ok: false as const, error: "workspace" };
  return { ok: true as const, id: value };
}
