/** Newest message the lead actually sees. Skips agent cards and manager alerts. */
export function latestCustomerPreview<T extends { audience: string }>(
  messagesNewestFirst: T[],
): T | null {
  return messagesNewestFirst.find((message) => message.audience === "lead") ?? null;
}
