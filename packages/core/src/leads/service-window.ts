/** Meta's customer-service window. Free-form replies are refused after this. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Stop a few minutes early so a send started at the edge is not rejected. */
export const WINDOW_SAFETY_MS = 5 * 60 * 1000;

export function serviceWindowIsOpen(lastInboundAt: Date | null, now = Date.now()): boolean {
  if (!lastInboundAt) return false;
  return now - lastInboundAt.getTime() < SERVICE_WINDOW_MS - WINDOW_SAFETY_MS;
}
