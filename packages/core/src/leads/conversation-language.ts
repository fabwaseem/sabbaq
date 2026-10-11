/**
 * Reply language for a conversation.
 *
 * Ported from Banowi. A language is a property of the conversation, not of
 * the last word. "Yes", "ok", and "done" do not switch an established
 * language. A real sentence still can, including an Arabic budget in the
 * middle of an English thread.
 */

const SHORT_WORDS = 3;

/** `ur-Latn` → `ur`. Our desk only stores `en` and `ar`, which have no suffix. */
export function baseLanguage(tag: string): string {
  const trimmed = tag.trim().toLowerCase();
  const dash = trimmed.indexOf("-");
  return dash === -1 ? trimmed : trimmed.slice(0, dash);
}

function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function resolveReplyLanguage(input: {
  established?: string | null;
  detected?: string | null;
  text?: string | null;
}): string {
  const detected = (input.detected ?? "").trim();
  const established = (input.established ?? "").trim();

  if (!established) return detected || "en";
  if (!detected) return established;

  if (baseLanguage(detected) === baseLanguage(established)) {
    return detected.includes("-") && !established.includes("-") ? detected : established;
  }

  if (wordCount(input.text ?? "") <= SHORT_WORDS) return established;
  return detected;
}

export function shouldPersistLanguage(established: string | null, resolved: string): boolean {
  return Boolean(resolved) && resolved !== established;
}
