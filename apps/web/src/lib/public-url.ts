/**
 * Absolute redirect targets for route handlers. Behind the proxy, `request.url` carries the
 * container's own address (`localhost:3000`), so a redirect built from it sends the browser to
 * localhost. `APP_ORIGIN` wins; otherwise the proxy's forwarded host and proto; `request.url` last.
 */
export function publicOrigin(
  request: { url: string; headers: { get(name: string): string | null } },
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = originFrom(env.APP_ORIGIN);
  if (configured) return configured;
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase() ?? "";
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase() ?? "";
  if (/^[a-z0-9.-]+(:\d{1,5})?$/.test(host) && (proto === "https" || proto === "http")) return `${proto}://${host}`;
  return new URL(request.url).origin;
}

/** `path` must be app-relative ("/login?error=..."); anything else is collapsed to "/". */
export function publicUrl(
  path: string,
  request: { url: string; headers: { get(name: string): string | null } },
  env: Record<string, string | undefined> = process.env,
): URL {
  const safe = path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\") ? path : "/";
  return new URL(safe, publicOrigin(request, env));
}

function originFrom(value: string | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}
