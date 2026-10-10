const EXEMPT = ["/health", "/login", "/maintenance", "/api/health"];

export function maintenanceRedirect(pathname: string, enabled: boolean, host = ""): boolean {
  if (!enabled) return false;
  const name = host.split(":")[0] ?? "";
  if (name === "admin.getsabbaq.com" || name.startsWith("admin.")) return false;
  const path = pathname.split("?")[0] || "/";
  if (EXEMPT.some((root) => path === root || path.startsWith(`${root}/`))) return false;
  return true;
}
