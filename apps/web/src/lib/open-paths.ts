const OPEN_EXACT = new Set(["/enter", "/health", "/maintenance", "/api/health", "/api/signup", "/api/verify", "/api/verify-resend", "/api/magic", "/api/magic-accept"]);

const OPEN_TREES = [
  "/login",
  "/forgot",
  "/invite",
  "/reset",
  "/signup",
  "/verify",
  "/magic",
  "/auth/google",
  "/api/login",
  "/api/forgot",
  "/api/reset",
  "/api/accept-invite",
];

/** Pages and routes that do not need a session cookie. */
export function isOpenAppPath(pathname: string): boolean {
  const path = pathname.split("?")[0] || "/";
  if (OPEN_EXACT.has(path)) return true;
  return OPEN_TREES.some((root) => path === root || path.startsWith(`${root}/`));
}

/** Signed in with no workspace yet: only create-workspace, sign-out, and the session API are useful. */
export function workspaceLessAllows(pathname: string): boolean {
  const path = pathname.split("?")[0] || "/";
  return path === "/welcome" || path.startsWith("/api/");
}
