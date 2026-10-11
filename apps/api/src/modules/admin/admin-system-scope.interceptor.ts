import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { productMode } from "@sabbaq/core";
import { Observable, lastValueFrom, of } from "rxjs";
import { isAdminKeyPath, requestPath } from "../desk/desk.guard";
import { withSystemScope } from "../workspace/workspace-scope";

/**
 * Admin-key and admin-session routes read across workspaces.
 * Product mode rejects those reads unless the handler runs inside system scope.
 * Brokerage routes are not admin-key paths, so their workspace scope is unchanged.
 *
 * Registered once as a global interceptor. It covers every admin controller,
 * including ones added later, as long as the path is an admin-key path.
 */
@Injectable()
export class AdminSystemScopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> | Promise<Observable<unknown>> {
    if (!productMode()) return next.handle();
    const req = context.switchToHttp().getRequest<{ path?: string; url?: string }>();
    const path = requestPath(req.path || req.url || "");
    if (!isAdminKeyPath(path)) return next.handle();
    return this.inSystemScope(next);
  }

  private async inSystemScope(next: CallHandler): Promise<Observable<unknown>> {
    const value = await withSystemScope(async () => await lastValueFrom(next.handle(), { defaultValue: undefined }));
    return of(value);
  }
}
