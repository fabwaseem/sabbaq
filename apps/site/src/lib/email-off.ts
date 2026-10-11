function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Cloudflare Email Obfuscation rewrites mailto links and bare addresses in the
 * HTML it delivers. That rewritten DOM no longer matches the server render, so
 * React throws a hydration error. These comments are Cloudflare's own switch
 * to leave the enclosed markup alone.
 */
export function emailOff(html: string): string {
  return `<!--email_off-->${html}<!--/email_off-->`;
}

export function mailtoLink(email: string, label = email): string {
  const safe = escapeHtml(email);
  return emailOff(`<a href="mailto:${safe}"><bdi dir="ltr">${escapeHtml(label)}</bdi></a>`);
}

/** Plain text that may contain an address. Non-address characters stay escaped. */
export function protectEmailText(text: string): string {
  return escapeHtml(text).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (email) => mailtoLink(email));
}

export function containsEmail(text: string): boolean {
  return /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text);
}
