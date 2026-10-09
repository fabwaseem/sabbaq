/** Pages and routes that do not need a session cookie. */
export function isOpenAppPath(pathname: string): boolean {
  const path = pathname.split("?")[0] || "/";
  return (
    path === "/login" ||
    path.startsWith("/login/") ||
    path === "/forgot" ||
    path.startsWith("/forgot/") ||
    path === "/invite" ||
    path.startsWith("/invite/") ||
    path === "/reset" ||
    path.startsWith("/reset/") ||
    path === "/enter" ||
    path === "/api/login" ||
    path.startsWith("/api/login/") ||
    path === "/api/forgot" ||
    path.startsWith("/api/forgot/") ||
    path === "/api/reset" ||
    path.startsWith("/api/reset/") ||
    path === "/api/accept-invite" ||
    path.startsWith("/api/accept-invite/")
  );
}
