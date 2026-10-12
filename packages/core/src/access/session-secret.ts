/** Production refuses a missing or short cookie secret. Development keeps the local fallback. */
export function resolveSessionSecret(env: { NODE_ENV?: string; SESSION_SECRET?: string }): string {
  const value = (env.SESSION_SECRET ?? "").trim();
  if (env.NODE_ENV === "production" && value.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters");
  }
  return value || "dev-session-secret";
}
