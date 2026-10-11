import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { productMode } from "@sabbaq/core";
import { Observable } from "rxjs";
import { permissionFor, type ProductRequest } from "../auth/product-auth";
import { withWorkspace } from "./workspace-scope";

/**
 * After the product guard has replaced x-workspace-id with the signed session,
 * keep that workspace on the async context for the Prisma extension.
 * Public, auth, session, and superadmin workspace routes opt in themselves.
 */
@Injectable()
export class WorkspaceScopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!productMode()) return next.handle();
    const req = context.switchToHttp().getRequest<ProductRequest>();
    const kind = permissionFor(req.method || "GET", req.path || req.url || "");
    if (kind === "public" || kind === "auth" || kind === "session" || kind === "workspaces" || kind === "deny") {
      return next.handle();
    }
    const workspaceId = headerOf(req, "x-workspace-id").trim();
    if (!workspaceId) return next.handle();
    return new Observable((subscriber) => {
      let subscription: { unsubscribe(): void } | undefined;
      let pending: Promise<unknown>;
      try {
        pending = withWorkspace(workspaceId, async () => {
          subscription = next.handle().subscribe(subscriber);
        });
      } catch (error) {
        subscriber.error(error);
        return () => undefined;
      }
      void pending.catch((error: unknown) => {
        subscriber.error(error);
      });
      return () => subscription?.unsubscribe();
    });
  }
}

function headerOf(req: ProductRequest, name: string): string {
  const direct = req.header?.(name) ?? req.header?.(name.toLowerCase());
  if (typeof direct === "string") return direct;
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] ?? "";
  return typeof raw === "string" ? raw : "";
}
