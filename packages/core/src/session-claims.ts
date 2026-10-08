export interface WorkspaceSessionClaims {
  workspaceId: string;
  role: string;
  email: string;
  superadmin: boolean;
  sessionVersion?: number;
}

/** A superadmin may open another workspace. The demo password cookie is not a session. */
export function switchWorkspaceClaims(
  claims: WorkspaceSessionClaims,
  workspaceId: string,
): WorkspaceSessionClaims | null {
  if (!claims.superadmin) return null;
  const next = workspaceId.trim();
  if (!next) return null;
  return {
    workspaceId: next,
    role: claims.role,
    email: claims.email,
    superadmin: true,
    ...(typeof claims.sessionVersion === "number" ? { sessionVersion: claims.sessionVersion } : {}),
  };
}
