const WORKSPACE_REQUIRED = "Workspace required";

export function isWorkspaceRequiredBody(body: string): boolean {
  const trimmed = body.trim();
  if (!trimmed) return false;
  try {
    const parsed = JSON.parse(trimmed) as { message?: unknown; error?: unknown };
    return parsed.message === WORKSPACE_REQUIRED || parsed.error === WORKSPACE_REQUIRED;
  } catch {
    return trimmed === WORKSPACE_REQUIRED;
  }
}

export function isDocumentNavigation(headers: { get(name: string): string | null }): boolean {
  const dest = headers.get("sec-fetch-dest");
  const mode = headers.get("sec-fetch-mode");
  if (dest === "document" || mode === "navigate") return true;
  return (headers.get("accept") ?? "").includes("text/html");
}

export type DeskProxyDecision =
  | { kind: "forward" }
  | { kind: "json"; status: 401; body: string }
  | { kind: "redirect"; location: "/admin"; status: 303 };

export function decideDeskProxy(input: { status: number; body: string; document: boolean }): DeskProxyDecision {
  if (input.status !== 401 || !isWorkspaceRequiredBody(input.body)) return { kind: "forward" };
  if (input.document) return { kind: "redirect", location: "/admin", status: 303 };
  return { kind: "json", status: 401, body: JSON.stringify({ error: WORKSPACE_REQUIRED }) };
}

export function deskFailureAction(body: string, pathname: string): { redirect: boolean; message: string | null } {
  if (!isWorkspaceRequiredBody(body)) return { redirect: false, message: null };
  return { redirect: !pathname.startsWith("/admin"), message: WORKSPACE_REQUIRED };
}

export function missingProductWorkspace(
  session: { superadmin?: boolean; workspaceId?: string | null } | null | undefined,
): boolean {
  return Boolean(session?.superadmin && !session.workspaceId?.trim());
}

export function holdDeskPage(input: {
  product: boolean;
  pathname: string;
  session: { superadmin?: boolean; workspaceId?: string | null } | null | undefined;
  sessionPending: boolean;
}): boolean {
  if (!input.product || input.pathname.startsWith("/admin")) return false;
  return input.sessionPending || missingProductWorkspace(input.session);
}
