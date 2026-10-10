import { NotFoundException, UnauthorizedException } from "@nestjs/common";
import { productMode } from "@sabbaq/core";
import { currentWorkspaceScope } from "./workspace-scope";

/**
 * Raw SQL does not enter the Prisma workspace extension.
 * In product mode a tenant statement may run only for the signed workspace,
 * or under system scope when the caller names that workspace on purpose.
 */
export function assertTenantRawWorkspace(workspaceId: string): void {
  if (!productMode()) return;
  const id = typeof workspaceId === "string" ? workspaceId.trim() : "";
  if (!id) throw new UnauthorizedException("Workspace required");
  const scope = currentWorkspaceScope();
  if (!scope) throw new UnauthorizedException("Workspace required");
  if (scope.kind === "system") return;
  if (scope.workspaceId !== id) throw new NotFoundException("Not found");
}
