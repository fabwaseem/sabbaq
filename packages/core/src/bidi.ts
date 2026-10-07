/** First Strong Isolate / Pop Directional Isolate. WhatsApp honors these. */
export const FSI = "\u2068";
export const PDI = "\u2069";

const ISOLATE_OPEN = new Set(["\u2066", "\u2067", FSI]);

/** Keep a Latin or numeric run in order inside Arabic text. */
export function isolateLtr(value: string): string {
  if (!value || value.includes(FSI)) return value;
  return `${FSI}${value}${PDI}`;
}

/**
 * A Latin name or place inside an Arabic sentence. Arabic-only text is left alone.
 * Trailing punctuation stays inside the isolate, so a colon or period cannot jump
 * to the other side of the name.
 */
export function embedLatin(value: string, trailing = ""): string {
  if (!value) return trailing;
  if (!/[A-Za-z0-9]/.test(value)) return `${value}${trailing}`;
  return isolateLtr(`${value}${trailing}`);
}

/**
 * Listing refs, prices, and phone numbers inside Arabic model text.
 * Template replies already isolate these. A rewrite often drops the marks.
 */
const MODEL_RUN = /[A-Z]{2,5}(?:-[A-Z0-9]+)+|AED\s*[\d,]+(?:\.\d+)?(?:\s?[mMkK])?|\+\d[\d\s()-]{6,}\d/g;

export function isolateModelRuns(text: string): string {
  if (!text || !/[\u0600-\u06FF]/.test(text)) return text;
  return text.replace(MODEL_RUN, (match, offset, whole) => {
    if (whole[offset - 1] === FSI) return match;
    return isolateLtr(match);
  });
}

/** A raw lead quote inside an otherwise LTR agent card. */
export function isolateQuote(text: string): string {
  if (!/[\u0600-\u06FF]/.test(text)) return text;
  return isolateLtr(text);
}

/**
 * Paragraph direction from the first strong character outside isolates.
 * A trailing Arabic quote must not flip an English card.
 */
export function paragraphDirection(text: string): "rtl" | "ltr" {
  let depth = 0;
  for (const ch of text) {
    if (ISOLATE_OPEN.has(ch)) {
      depth += 1;
      continue;
    }
    if (ch === PDI) {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth > 0) continue;
    if (/[\u0590-\u08FF]/.test(ch)) return "rtl";
    if (/[A-Za-z]/.test(ch)) return "ltr";
  }
  return "ltr";
}
