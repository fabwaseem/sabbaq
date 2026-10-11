import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { productMode, resolveSessionSecret } from "@sabbaq/core";
import { AuthService } from "./auth.service";
import { authorizeProductRequest, type ProductRequest } from "./product-auth";

@Injectable()
export class ProductAuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!productMode()) return true;
    const req = context.switchToHttp().getRequest<ProductRequest>();
    await authorizeProductRequest(req, {
      secret: resolveSessionSecret(process.env),
      loadUser: (email) => this.auth.loadUser(email),
      sessionRevoked: (sid) => this.auth.sessionRevoked(sid),
    });
    return true;
  }
}
