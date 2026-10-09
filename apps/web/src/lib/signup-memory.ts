const KEY = "sb-signup";

export interface SignupMemory {
  email: string;
  /** Only present when the API runs without mail outside production. */
  link: string | null;
}

/** Tab-scoped, so the check-email page can resend without putting the address in the URL. */
export function rememberSignup(value: SignupMemory): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Private mode or storage off: the page falls back to asking for the email.
  }
}

export function recallSignup(): SignupMemory | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SignupMemory>;
    if (typeof parsed.email !== "string" || !parsed.email.includes("@")) return null;
    return { email: parsed.email, link: typeof parsed.link === "string" ? verifyPath(parsed.link) : null };
  } catch {
    return null;
  }
}

export function forgetSignup(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Keeps only `/verify/<token>`, so a stored link can never point off this app. */
export function verifyPath(link: string): string | null {
  const match = /\/verify\/([A-Za-z0-9_-]{1,128})$/.exec(link.trim());
  return match ? `/verify/${match[1]}` : null;
}
