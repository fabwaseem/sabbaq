import { BadRequestException, Body, ConflictException, Controller, Header, Post, UnauthorizedException, UseGuards } from "@nestjs/common";
import { AdminApiKeyGuard } from "./admin-demo.controller";
import { CryptoService } from "../crypto/crypto.service";
import { PrismaService } from "../common/prisma.service";
import { AdminPublic } from "./admin-perm";
import { confirmTotp, saveTotpSecret, startTotp, type TotpStore, type TotpUser } from "./admin-totp";
import { authenticateAdmin, type AdminUserRow } from "./admin-users";

@Controller("admin/totp")
@UseGuards(AdminApiKeyGuard)
export class AdminTotpController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
  ) {}

  @Post("setup")
  @Header("Cache-Control", "no-store")
  @AdminPublic()
  async setup(@Body() body: unknown) {
    const user = await this.verified(body);
    if (user.totpConfirmedAt) throw new ConflictException({ ok: false, error: "totp_confirmed" });
    const started = startTotp({ email: user.email });
    await saveTotpSecret(this.prisma as unknown as TotpStore, user.id, this.crypto.encrypt(started.secret));
    return { ok: true as const, secret: started.secret, otpauthUrl: started.otpauthUrl };
  }

  @Post("confirm")
  @Header("Cache-Control", "no-store")
  @AdminPublic()
  async confirm(@Body() body: unknown) {
    const user = await this.verified(body);
    const code = textField(body, "code");
    const result = await confirmTotp({
      store: this.prisma as unknown as TotpStore,
      user: user as TotpUser,
      code,
      decrypt: (payload) => this.crypto.decrypt(payload),
    });
    if (!result.ok && result.error === "confirmed") throw new ConflictException({ ok: false, error: "totp_confirmed" });
    if (!result.ok && result.error === "missing") throw new BadRequestException({ ok: false, error: "totp_missing" });
    if (!result.ok) throw new UnauthorizedException({ ok: false, error: "invalid" });
    return { ok: true as const, recoveryCodes: result.recoveryCodes };
  }

  private async verified(body: unknown): Promise<AdminUserRow> {
    const email = textField(body, "email");
    const password = textField(body, "password");
    if (!email || !password) throw new UnauthorizedException({ ok: false, error: "invalid" });
    const result = await authenticateAdmin({ store: this.prisma, email, password });
    if (!result.ok) throw new UnauthorizedException({ ok: false, error: result.error });
    return result.user;
  }
}

function textField(body: unknown, name: string): string {
  if (!body || typeof body !== "object" || !(name in body)) return "";
  const value = (body as Record<string, unknown>)[name];
  return typeof value === "string" ? value : "";
}
