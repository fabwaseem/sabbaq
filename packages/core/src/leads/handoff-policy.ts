/**
 * When the assistant stops talking.
 *
 * Banowi pauses the model for hours after a human takes a shop chat, and
 * keeps that pause in Redis. This desk has no Redis. The pause is the
 * `handoffSent` flag on the lead: once an agent has the lead, free text does
 * not start a new qualification. A viewing-slot tap still reaches the agent,
 * and only the agent's confirm books the viewing.
 */

export function assistantPaused(handoffSent: boolean): boolean {
  return handoffSent;
}

/** Slot and other button taps are still delivered. Free text is not re-qualified. */
export function leadTurnReachesAssistant(handoffSent: boolean, selectionId?: string | null): boolean {
  if (!assistantPaused(handoffSent)) return true;
  return Boolean(selectionId);
}
