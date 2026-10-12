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
  | { kind: "redirect"; location: "/"; status: 303 };

/** Zero leads with nothing open is an empty inbox. A missing list is still loading. */
export function conversationMiddle(leadCount: number | null, openId: string | null | undefined): "empty" | "open" {
  if (leadCount === 0 && !openId) return "empty";
  return "open";
}

export function decideDeskProxy(input: { status: number; body: string; document: boolean }): DeskProxyDecision {
  if (input.status !== 401 || !isWorkspaceRequiredBody(input.body)) return { kind: "forward" };
  if (input.document) return { kind: "redirect", location: "/", status: 303 };
  return { kind: "json", status: 401, body: JSON.stringify({ error: WORKSPACE_REQUIRED }) };
}

export function deskFailureAction(body: string, pathname: string): { redirect: boolean; message: string | null } {
  if (!isWorkspaceRequiredBody(body)) return { redirect: false, message: null };
  return { redirect: pathname !== "/", message: WORKSPACE_REQUIRED };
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
  if (!input.product) return false;
  return input.sessionPending || missingProductWorkspace(input.session);
}
