import { BadRequestException, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { randomInt } from "crypto";
import { DEFAULT_TEMPLATES, productMode, tokenDaysLeft, tokenExpiresAt, tokenHealth, type TokenHealth } from "@sabbaq/core";
import { CryptoService, v2Configured } from "./crypto.service";
import { loadConfig } from "./config";
import { PrismaService } from "./prisma.service";
import { WhatsAppService, WhatsappPermanentError, redactTokens, type WhatsappContext } from "./whatsapp";
import { withSystemScope, withWorkspace } from "./workspace-scope";

const GRAPH_BASE = "https://graph.facebook.com";
/** Ids are interpolated into Graph paths, so slashes, dots and query characters are refused. */
const META_ID = /^[\w-]{1,64}$/;

const ONBOARDING_ERROR = {
  PIN_MISMATCH: 133_005,
  PIN_LOCKED: 133_006,
  ALREADY_REGISTERED: 133_015,
} as const;

export interface EmbeddedSignupInput {
  code: string;
  phoneNumberId: string;
  wabaId: string;
  businessId?: string;
}

export interface TemplateFailure {
  name: string;
  language: string;
  message: string;
}

const TEMPLATE_EXISTS = /already exists/i;

export interface ConnectionStatus {
  connected: boolean;
  phoneNumberId: string | null;
  wabaId: string | null;
  businessId: string | null;
  displayNumber: string | null;
  verifiedName: string | null;
  source: string | null;
  connectedAt: string | null;
  tokenExpiresAt: string | null;
  tokenStatus: TokenHealth;
  systemUserTokenLast4: string | null;
  daysLeft: number | null;
  circuitOpen: boolean;
  throttled: boolean;
  historyNote: string | null;
}

/**
 * Embedded Signup v4 for one brokerage per WABA.
 *
 * Ported from Banowi's signup service, without the Shopify store requirement.
 * The authorization code is exchanged for a business token, the app is
 * subscribed (including coexistence fields), and the number is registered.
 * The token and the two-step PIN are encrypted before they are stored.
 * Expiry is recorded as 60 days from the exchange. Banowi did not track it.
 */
@Injectable()
export class OnboardingService {
  private readonly log = new Logger(OnboardingService.name);
  private readonly config = loadConfig();

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly whatsapp: WhatsAppService,
  ) {}

  publicConfig() {
    return {
      available: Boolean(this.config.metaAppId && this.config.metaEsConfigId),
      appId: this.config.metaAppId || null,
      configId: this.config.metaEsConfigId || null,
      apiVersion: this.config.whatsappGraphVersion,
    };
  }

  async status(workspaceId?: string): Promise<ConnectionStatus> {
    const id = this.workspaceIdOrDemo(workspaceId);
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId: id } });
    const health = this.whatsapp.healthOf(row ? id : "env");
    if (!row) {
      return {
        connected: false,
        phoneNumberId: null,
        wabaId: null,
        businessId: null,
        displayNumber: null,
        verifiedName: null,
        source: null,
        connectedAt: null,
        tokenExpiresAt: null,
        tokenStatus: "missing",
        systemUserTokenLast4: null,
        daysLeft: null,
        circuitOpen: health.circuitOpen,
        throttled: health.throttled,
        historyNote: null,
      };
    }
    return {
      connected: true,
      phoneNumberId: row.phoneNumberId,
      wabaId: row.wabaId,
      businessId: row.businessId,
      displayNumber: row.displayNumber,
      verifiedName: row.verifiedName,
      source: row.source,
      connectedAt: row.connectedAt.toISOString(),
      tokenExpiresAt: row.tokenExpiresAt ? row.tokenExpiresAt.toISOString() : null,
      tokenStatus: tokenHealth({
        connected: true,
        expiresAt: row.tokenExpiresAt,
        isValid: row.tokenInvalid ? false : row.tokenIsValid,
        checkedAt: row.tokenCheckedAt,
      }),
      systemUserTokenLast4: row.systemUserTokenLast4 ?? null,
      daysLeft: tokenDaysLeft(row.tokenExpiresAt),
      circuitOpen: health.circuitOpen,
      throttled: health.throttled,
      historyNote: row.historyNote,
    };
  }

  /**
   * Live Cloud API context for one workspace.
   * Only the demo id may use the settings row or the env test token.
   * Any other id returns that workspace's connection, or null.
   */
  async context(workspaceId: string): Promise<WhatsappContext | null> {
    if (!workspaceId) return null;
    if (productMode()) {
      const row = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } });
      return row ? this.contextFrom(workspaceId, row) : null;
    }
    const scoped = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } });
    const row =
      scoped ??
      (workspaceId === "demo"
        ? await this.prisma.whatsAppConnection.findUnique({ where: { settingsId: 1 } })
        : null);
    if (row) return this.contextFrom(workspaceId, row);
    if (workspaceId === "demo") return this.whatsapp.envContext();
    return null;
  }

  private contextFrom(
    workspaceId: string,
    row: { phoneNumberId: string; systemUserTokenEnc?: string | null; accessTokenEnc: string; displayNumber?: string | null },
  ): WhatsappContext {
    return {
      brokerageId: workspaceId,
      phoneNumberId: row.phoneNumberId,
      accessToken: this.crypto.decrypt(row.systemUserTokenEnc || row.accessTokenEnc),
      label: row.displayNumber || row.phoneNumberId,
    };
  }

  async acceptsPhoneNumber(phoneNumberId: string): Promise<boolean> {
    if (productMode()) return false;
    if (!phoneNumberId) return true;
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { settingsId: 1 } });
    const expected = row?.phoneNumberId || this.config.whatsappPhoneNumberId;
    if (!expected) return true;
    return expected === phoneNumberId;
  }

  async noteHistory(note: string | null, workspaceId?: string) {
    if (!note) return;
    const row = await this.connectionForNote(workspaceId);
    if (!row) return;
    await this.prisma.whatsAppConnection.update({
      where: { id: row.id },
      data: { historyNote: note },
    });
  }

  async noteAppState(snapshot: unknown, workspaceId?: string) {
    const row = await this.connectionForNote(workspaceId);
    if (!row) return;
    await this.prisma.whatsAppConnection.update({
      where: { id: row.id },
      data: { appState: snapshot as object },
    });
  }

  /** Demo mode still writes the single settings connection. Product mode never does. */
  private async connectionForNote(workspaceId?: string) {
    if (!productMode()) return this.prisma.whatsAppConnection.findUnique({ where: { settingsId: 1 } });
    if (!workspaceId) return null;
    return this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } });
  }

  async complete(input: EmbeddedSignupInput, workspaceId?: string): Promise<ConnectionStatus> {
    workspaceId = this.workspaceIdOrDemo(workspaceId);
    if (!this.config.metaAppId || !this.config.metaEsConfigId) {
      throw new ServiceUnavailableException({ code: "signup_unavailable", message: "Embedded Signup is not configured — set META_APP_ID and META_ES_CONFIG_ID" });
    }
    if (!this.config.whatsappAppSecret) {
      throw new ServiceUnavailableException({ code: "signup_unavailable", message: "Set WHATSAPP_APP_SECRET before exchanging a signup code" });
    }
    if (productMode() && !v2Configured()) {
      throw new ServiceUnavailableException({ code: "encryption_required", message: "Set ENCRYPTION_KEY_V2 and ENCRYPTION_SALT_V2 before connecting a number" });
    }
    const field = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const phoneNumberId = field(input?.phoneNumberId);
    const wabaId = field(input?.wabaId);
    const code = field(input?.code);
    const businessId = field(input?.businessId);
    if (!META_ID.test(phoneNumberId) || !META_ID.test(wabaId) || !code || code.length > 4096 || (businessId && !META_ID.test(businessId))) {
      throw new BadRequestException({ code: "signup_invalid", message: "Signup needs a code, a phone number id, and a WABA id" });
    }

    await this.assertOwnedByWorkspace(phoneNumberId, wabaId, workspaceId);

    const accessToken = await this.exchangeCode(code);
    let profile: { number: string; verifiedName: string | null };
    try {
      profile = await this.whatsapp.verifyNumber(phoneNumberId, accessToken);
    } catch (err) {
      if (err instanceof WhatsappPermanentError) {
        throw new BadRequestException({ code: "credentials_rejected", message: `Meta rejected these credentials: ${redactTokens(err.message) ?? "rejected"}` });
      }
      throw err;
    }

    try {
      await this.whatsapp.subscribeAppToWaba(wabaId, accessToken);
    } catch (err) {
      throw new BadRequestException({
        code: "subscribe_failed",
        message: `Meta would not send webhooks for this account: ${redactTokens((err as Error).message) ?? "subscribe failed"}`,
      });
    }
    try {
      await this.overrideWebhook(workspaceId, wabaId, accessToken);
    } catch (err) {
      const detail = redactTokens(err instanceof Error ? err.message : "override failed");
      this.log.warn(`Webhook override failed for workspace ${workspaceId}: ${detail ?? "override failed"}`);
    }

    const existing = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } });
    const pin = existing?.pinEnc ? this.crypto.decrypt(existing.pinEnc) : String(randomInt(100_000, 1_000_000));
    await this.registerNumber(phoneNumberId, accessToken, pin);

    const data = {
      phoneNumberId,
      wabaId,
      businessId: businessId || null,
      accessTokenEnc: this.crypto.encrypt(accessToken),
      pinEnc: this.crypto.encrypt(pin),
      displayNumber: profile.number,
      verifiedName: profile.verifiedName,
      source: "embedded_signup",
      connectedAt: new Date(),
    };
    if (existing) {
      await this.prisma.whatsAppConnection.update({ where: { id: existing.id }, data });
    } else {
      await this.prisma.whatsAppConnection.create({
        data: { settingsId: workspaceId === "demo" ? 1 : null, workspaceId, ...data },
      });
    }
    this.log.log(`WhatsApp connected for workspace ${workspaceId} via Embedded Signup`);
    await this.recordTokenHealth(workspaceId, accessToken);
    return this.status(workspaceId);
  }

  async setSystemUserToken(workspaceId: string, token: string): Promise<{ systemUserTokenLast4: string }> {
    const clean = token.trim();
    if (clean.length < 8) throw new BadRequestException("Paste the system-user token");
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } });
    if (!row) throw new BadRequestException("Connect WhatsApp before saving a system-user token");
    const checked = await this.whatsapp.debugToken(clean);
    if (!checked?.isValid) throw new BadRequestException("Meta rejected this system-user token");
    const last4 = clean.slice(-4);
    await this.prisma.whatsAppConnection.update({
      where: { id: row.id },
      data: { systemUserTokenEnc: this.crypto.encrypt(clean), systemUserTokenLast4: last4 },
    });
    await this.recordTokenHealth(workspaceId, clean);
    return { systemUserTokenLast4: last4 };
  }

  async markTokenInvalid(workspaceId: string) {
    if (!workspaceId || !this.prisma.whatsAppConnection?.update) return;
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } });
    if (!row) return;
    await this.prisma.whatsAppConnection.update({
      where: { id: row.id },
      data: { tokenInvalid: true, tokenIsValid: false, tokenCheckedAt: new Date() },
    });
    this.log.warn(`WhatsApp token marked invalid for workspace ${workspaceId}`);
  }

  async refreshAllTokens(options?: { oncePerDay?: boolean }): Promise<Array<{ workspaceId: string; health: TokenHealth; managerPhone: string; brandName: string }>> {
    if (!this.prisma.whatsAppConnection?.findMany) return [];
    const rows = await withSystemScope(async () => await this.prisma.whatsAppConnection.findMany());
    const alerts: Array<{ workspaceId: string; health: TokenHealth; managerPhone: string; brandName: string }> = [];
    for (const row of rows) {
      if (!row.workspaceId) continue;
      const claimed = await withWorkspace(row.workspaceId, async () => await this.claimTokenHealthDay(row.id, options?.oncePerDay === true));
      if (claimed === "taken") continue;
      try {
        const alert = await withWorkspace(row.workspaceId, async () => {
          const token = this.crypto.decrypt(row.systemUserTokenEnc || row.accessTokenEnc);
          await this.recordTokenHealth(row.workspaceId, token);
          const fresh = await this.prisma.whatsAppConnection.findUnique({ where: { id: row.id } });
          if (!fresh) return null;
          const health = tokenHealth({
            connected: true,
            expiresAt: fresh.tokenExpiresAt,
            isValid: fresh.tokenInvalid ? false : fresh.tokenIsValid,
            checkedAt: fresh.tokenCheckedAt,
          });
          if (health !== "expiring" && health !== "invalid") return null;
          const alerted = fresh.tokenAlertedAt;
          if (alerted && Date.now() - alerted.getTime() < 24 * 60 * 60 * 1000) return null;
          await this.prisma.whatsAppConnection.update({ where: { id: fresh.id }, data: { tokenAlertedAt: new Date() } });
          const workspace = this.prisma.workspace?.findUnique
            ? await this.prisma.workspace.findUnique({ where: { id: row.workspaceId } })
            : null;
          return {
            workspaceId: row.workspaceId,
            health,
            managerPhone: workspace?.managerPhone ?? "",
            brandName: workspace?.brandName ?? "Workspace",
          };
        });
        if (alert) alerts.push(alert);
      } catch (error) {
        if (claimed === "claimed") await withWorkspace(row.workspaceId, async () => await this.releaseTokenHealthDay(row.id));
        throw error;
      }
    }
    return alerts;
  }

  /** Clear today's claim so a failed check or alert can run again. */
  async releaseTokenHealthClaim(workspaceId: string) {
    if (!workspaceId || typeof this.prisma.whatsAppConnection?.updateMany !== "function") return;
    await withWorkspace(workspaceId, async () => await this.prisma.whatsAppConnection.updateMany({
        where: { workspaceId },
        data: { tokenHealthDay: null, tokenAlertedAt: null },
      }),
    );
  }

  private async claimTokenHealthDay(id: string, oncePerDay: boolean): Promise<"skipped" | "claimed" | "taken"> {
    if (!oncePerDay || typeof this.prisma.whatsAppConnection.updateMany !== "function") return "skipped";
    const day = new Date().toISOString().slice(0, 10);
    const claimed = await this.prisma.whatsAppConnection.updateMany({
      where: {
        id,
        OR: [{ tokenHealthDay: null }, { tokenHealthDay: { not: day } }],
      },
      data: { tokenHealthDay: day },
    });
    return claimed.count === 1 ? "claimed" : "taken";
  }

  private async releaseTokenHealthDay(id: string) {
    if (typeof this.prisma.whatsAppConnection.updateMany !== "function") return;
    const day = new Date().toISOString().slice(0, 10);
    await this.prisma.whatsAppConnection.updateMany({
      where: { id, tokenHealthDay: day },
      data: { tokenHealthDay: null },
    });
  }

  private async recordTokenHealth(workspaceId: string, token: string) {
    const checked = await this.whatsapp.debugToken(token);
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } });
    if (!row) return;
    if (!checked) {
      const fallback = row.tokenExpiresAt == null;
      this.log.warn(
        fallback
          ? `debug_token failed for workspace ${workspaceId}; using the 60 day fallback`
          : `debug_token failed for workspace ${workspaceId}; keeping the stored expiry`,
      );
      await this.prisma.whatsAppConnection.update({
        where: { id: row.id },
        data: {
          tokenCheckedAt: new Date(),
          ...(fallback ? { tokenExpiresAt: tokenExpiresAt() } : {}),
        },
      });
      return;
    }
    await this.prisma.whatsAppConnection.update({
      where: { id: row.id },
      data: {
        tokenExpiresAt: checked.expiresAt,
        tokenIsValid: checked.isValid,
        tokenInvalid: !checked.isValid,
        tokenScopes: checked.scopes,
        tokenCheckedAt: new Date(),
      },
    });
  }

  async approvedTemplate(workspaceId: string, name: string, language: string): Promise<boolean> {
    if (!this.prisma.whatsAppTemplate?.findUnique) return false;
    const row = await this.prisma.whatsAppTemplate.findUnique({
      where: { workspaceId_name_language: { workspaceId, name, language } },
    });
    return row?.status?.toUpperCase() === "APPROVED";
  }

  async listTemplates(workspaceId?: string) {
    const id = this.workspaceIdOrDemo(workspaceId);
    if (!this.prisma.whatsAppTemplate?.findMany) return [];
    return this.prisma.whatsAppTemplate.findMany({ where: { workspaceId: id }, orderBy: { name: "asc" } });
  }

  async syncTemplates(workspaceId?: string) {
    const id = this.workspaceIdOrDemo(workspaceId);
    const ctx = await this.context(id);
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId: id } });
    if (!ctx || !row) throw new BadRequestException("Connect WhatsApp before syncing templates");
    const remote = await this.whatsapp.listMessageTemplates(row.wabaId, ctx.accessToken);
    for (const template of remote) {
      if (!template.name || !template.language) continue;
      await this.prisma.whatsAppTemplate.upsert({
        where: { workspaceId_name_language: { workspaceId: id, name: template.name, language: template.language } },
        update: { status: template.status || "UNKNOWN", category: template.category || "UTILITY" },
        create: {
          workspaceId: id,
          name: template.name,
          language: template.language,
          category: template.category || "UTILITY",
          status: template.status || "UNKNOWN",
        },
      });
    }
    return this.listTemplates(id);
  }

  async submitDefaultTemplates(workspaceId?: string) {
    const id = this.workspaceIdOrDemo(workspaceId);
    const ctx = await this.context(id);
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId: id } });
    if (!ctx || !row) throw new BadRequestException("Connect WhatsApp before submitting templates");
    const failed: TemplateFailure[] = [];
    for (const template of DEFAULT_TEMPLATES) {
      let status: string;
      try {
        status = await this.whatsapp.createMessageTemplate(row.wabaId, ctx.accessToken, template);
      } catch (error) {
        const message = redactTokens(error instanceof Error ? error.message : "submit failed") ?? "submit failed";
        // A name Meta already has keeps its own status; the sync below reads it.
        if (TEMPLATE_EXISTS.test(message)) continue;
        this.log.warn(`Template ${template.name}/${template.language} was not submitted for workspace ${id}: ${message}`);
        failed.push({ name: template.name, language: template.language, message });
        continue;
      }
      await this.prisma.whatsAppTemplate.upsert({
        where: { workspaceId_name_language: { workspaceId: id, name: template.name, language: template.language } },
        update: { status, category: template.category },
        create: { workspaceId: id, name: template.name, language: template.language, category: template.category, status },
      });
    }
    let synced = true;
    try {
      await this.syncTemplates(id);
    } catch (error) {
      synced = false;
      this.log.warn(`Template sync after submit failed for workspace ${id}: ${redactTokens(error instanceof Error ? error.message : "sync failed")}`);
    }
    return { templates: await this.listTemplates(id), failed, synced };
  }

  private workspaceIdOrDemo(workspaceId?: string): string {
    const key = workspaceId?.trim() ?? "";
    if (key) return key;
    if (productMode()) throw new UnauthorizedException("Workspace required");
    return "demo";
  }

  private async overrideWebhook(workspaceId: string, wabaId: string, accessToken: string) {
    if (!this.config.publicWebhookBaseUrl || !this.prisma.workspace?.findUnique) return;
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace?.webhookOverride) return;
    const callbackUrl = `${this.config.publicWebhookBaseUrl}/v1/webhooks/whatsapp/${workspace.slug}`;
    await this.whatsapp.overrideCallback(wabaId, accessToken, callbackUrl, this.config.whatsappVerifyToken);
  }

  async disconnect(workspaceId?: string): Promise<ConnectionStatus> {
    workspaceId = this.workspaceIdOrDemo(workspaceId);
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } });
    if (row) {
      try {
        const token = this.crypto.decrypt(row.accessTokenEnc);
        await this.whatsapp.unsubscribeAppFromWaba(row.wabaId, token);
      } catch (error) {
        const detail = redactTokens(error instanceof Error ? error.message : "unsubscribe failed");
        this.log.warn(`Could not unsubscribe WABA ${row.wabaId}: ${detail ?? "unsubscribe failed"}`);
      }
    }
    await this.prisma.whatsAppConnection.deleteMany({ where: { workspaceId } });
    return this.status(workspaceId);
  }

  private async assertOwnedByWorkspace(phoneNumberId: string, wabaId: string, workspaceId: string) {
    const byPhone = await withSystemScope(async () => await this.prisma.whatsAppConnection.findUnique({ where: { phoneNumberId } }));
    if (byPhone && byPhone.workspaceId !== workspaceId) {
      throw new BadRequestException({ code: "number_taken", message: "That WhatsApp number is already connected to another workspace" });
    }
    const byWaba = await withSystemScope(async () => await this.prisma.whatsAppConnection.findUnique({ where: { wabaId } }));
    if (byWaba && byWaba.workspaceId !== workspaceId) {
      throw new BadRequestException({ code: "waba_taken", message: "That WhatsApp Business Account is already connected to another workspace" });
    }
  }

  private async exchangeCode(code: string): Promise<string> {
    const url = new URL(`${GRAPH_BASE}/${this.config.whatsappGraphVersion}/oauth/access_token`);
    url.searchParams.set("client_id", this.config.metaAppId);
    url.searchParams.set("client_secret", this.config.whatsappAppSecret);
    url.searchParams.set("code", code);
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const body = (await res.json().catch(() => null)) as { access_token?: string; error?: { message?: string } } | null;
    if (!res.ok || !body?.access_token) {
      throw new BadRequestException({
        code: "code_exchange_failed",
        message: `Meta did not exchange the signup code: ${redactTokens(body?.error?.message) ?? `HTTP ${res.status}`}`,
      });
    }
    return body.access_token;
  }

  private async registerNumber(phoneNumberId: string, accessToken: string, pin: string): Promise<void> {
    const res = await fetch(`${GRAPH_BASE}/${this.config.whatsappGraphVersion}/${phoneNumberId}/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ messaging_product: "whatsapp", pin }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) return;
    const body = (await res.json().catch(() => null)) as { error?: { code?: number; message?: string } } | null;
    const code = body?.error?.code;
    const detail = redactTokens(body?.error?.message) ?? `HTTP ${res.status}`;
    if (code === ONBOARDING_ERROR.ALREADY_REGISTERED) return;
    if (code === ONBOARDING_ERROR.PIN_MISMATCH || code === ONBOARDING_ERROR.PIN_LOCKED) {
      throw new BadRequestException({
        code: "pin_mismatch",
        message: "This number already has a two-step verification PIN set outside this app. Turn two-step verification off in WhatsApp Manager, then connect again.",
      });
    }
    this.log.error(`Could not register ${phoneNumberId}: ${detail}`);
    throw new ServiceUnavailableException({ code: "register_failed", message: `Meta could not register this number: ${detail}` });
  }
}
