/**
 * Checks a drafted reply for things no reviewer should have to judge.
 *
 * Ported from Banowi's agent reply guards. The case that reached a customer
 * was a bracketed label standing in for a URL (`[Order Invoice Link]`).
 * Listing facts still come only from the listings table; this stops a
 * placeholder from being sent as if it were a link.
 */

/** Anything in brackets or angle brackets, short enough to be a label. */
const BRACKETED = /\[[^\]\n]{0,80}\]|<[^>\n]{0,80}>/g;

/** The words that turn a bracketed label into a promise of a URL. */
const LINK_WORDS = /\b(link|url|invoice|href|insert)\b/i;

/**
 * Placeholders where a link should be.
 *
 * A real URL inside the brackets, or markdown `[label](https://…)`, is left
 * alone. A label that only promises a link is rejected.
 */
export function fabricatedLinkIssues(reply: string): string[] {
  for (const match of reply.matchAll(BRACKETED)) {
    const token = match[0];
    if (/https?:\/\//i.test(token)) continue;
    if (reply[(match.index ?? 0) + token.length] === "(") continue;
    if (!LINK_WORDS.test(token)) continue;
    return [
      `You wrote "${token}" where a link should be. That is a placeholder, not a URL. ` +
        "Remove it and say plainly what you can share from the listings.",
    ];
  }
  return [];
}
