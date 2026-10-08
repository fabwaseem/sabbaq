import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { randomInt } from "crypto";
import { tokenDaysLeft, tokenExpiresAt, tokenExpiryStatus, type TokenExpiryStatus } from "@awwal/core";
import { CryptoService } from "./crypto.service";
import { loadConfig } from "./config";
import { PrismaService } from "./prisma.service";
import { WhatsAppService, WhatsappPermanentError, redactTokens, type WhatsappContext } from "./whatsapp";

const GRAPH_BASE = "https://graph.facebook.com";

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
  tokenStatus: TokenExpiryStatus;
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

  async status(workspaceId = "demo"): Promise<ConnectionStatus> {
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } });
    const health = this.whatsapp.healthOf(row ? workspaceId : "env");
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
      tokenExpiresAt: row.tokenExpiresAt.toISOString(),
      tokenStatus: tokenExpiryStatus(row.tokenExpiresAt),
      daysLeft: tokenDaysLeft(row.tokenExpiresAt),
      circuitOpen: health.circuitOpen,
      throttled: health.throttled,
      historyNote: row.historyNote,
    };
  }

  /** Live Cloud API context. The stored brokerage token wins over the env test token. */
  async context(workspaceId?: string | null): Promise<WhatsappContext | null> {
    const scoped = workspaceId
      ? await this.prisma.whatsAppConnection.findUnique({ where: { workspaceId } })
      : null;
    const row = scoped ?? (await this.prisma.whatsAppConnection.findUnique({ where: { settingsId: 1 } }));
    if (workspaceId && workspaceId !== "demo" && !scoped) return null;
    if (row) {
      return {
        brokerageId: workspaceId || row.workspaceId || "1",
        phoneNumberId: row.phoneNumberId,
        accessToken: this.crypto.decrypt(row.accessTokenEnc),
        label: row.displayNumber || row.phoneNumberId,
      };
    }
    return this.whatsapp.envContext();
  }

  async acceptsPhoneNumber(phoneNumberId: string): Promise<boolean> {
    if (!phoneNumberId) return true;
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { settingsId: 1 } });
    const expected = row?.phoneNumberId || this.config.whatsappPhoneNumberId;
    if (!expected) return true;
    return expected === phoneNumberId;
  }

  async noteHistory(note: string | null) {
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { settingsId: 1 } });
    if (!row || !note) return;
    await this.prisma.whatsAppConnection.update({
      where: { id: row.id },
      data: { historyNote: note },
    });
  }

  async noteAppState(snapshot: unknown) {
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { settingsId: 1 } });
    if (!row) return;
    await this.prisma.whatsAppConnection.update({
      where: { id: row.id },
      data: { appState: snapshot as object },
    });
  }

  async complete(input: EmbeddedSignupInput): Promise<ConnectionStatus> {
    if (!this.config.metaAppId || !this.config.metaEsConfigId) {
      throw new ServiceUnavailableException("Embedded Signup is not configured — set META_APP_ID and META_ES_CONFIG_ID");
    }
    if (!this.config.whatsappAppSecret) {
      throw new ServiceUnavailableException("Set WHATSAPP_APP_SECRET before exchanging a signup code");
    }
    const phoneNumberId = input.phoneNumberId.trim();
    const wabaId = input.wabaId.trim();
    if (!phoneNumberId || !wabaId || !input.code.trim()) {
      throw new BadRequestException("Signup needs a code, a phone number id, and a WABA id");
    }

    await this.assertOwnedByThisBrokerage(phoneNumberId, wabaId);

    const accessToken = await this.exchangeCode(input.code.trim());
    let profile: { number: string; verifiedName: string | null };
    try {
      profile = await this.whatsapp.verifyNumber(phoneNumberId, accessToken);
    } catch (err) {
      if (err instanceof WhatsappPermanentError) {
        throw new BadRequestException(`Meta rejected these credentials: ${err.message}`);
      }
      throw err;
    }

    try {
      await this.whatsapp.subscribeAppToWaba(wabaId, accessToken);
    } catch (err) {
      throw new BadRequestException(`Meta would not send webhooks for this account: ${(err as Error).message}`);
    }

    const existing = await this.prisma.whatsAppConnection.findUnique({ where: { settingsId: 1 } });
    const pin = existing?.pinEnc ? this.crypto.decrypt(existing.pinEnc) : String(randomInt(100_000, 1_000_000));
    await this.registerNumber(phoneNumberId, accessToken, pin);

    const expires = tokenExpiresAt();
    const data = {
      phoneNumberId,
      wabaId,
      businessId: input.businessId?.trim() || null,
      accessTokenEnc: this.crypto.encrypt(accessToken),
      pinEnc: this.crypto.encrypt(pin),
      displayNumber: profile.number,
      verifiedName: profile.verifiedName,
      source: "embedded_signup",
      connectedAt: new Date(),
      tokenExpiresAt: expires,
    };
    if (existing) {
      await this.prisma.whatsAppConnection.update({ where: { id: existing.id }, data });
    } else {
      await this.prisma.whatsAppConnection.create({ data: { settingsId: 1, workspaceId: "demo", ...data } });
    }
    this.log.log(`WhatsApp ${profile.number} connected for brokerage 1 via Embedded Signup`);
    return this.status();
  }

  async disconnect(workspaceId = "demo"): Promise<ConnectionStatus> {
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

  private async assertOwnedByThisBrokerage(phoneNumberId: string, wabaId: string) {
    const byPhone = await this.prisma.whatsAppConnection.findUnique({ where: { phoneNumberId } });
    if (byPhone && byPhone.settingsId !== 1) {
      throw new BadRequestException("That WhatsApp number is already connected to another brokerage");
    }
    const byWaba = await this.prisma.whatsAppConnection.findUnique({ where: { wabaId } });
    if (byWaba && byWaba.settingsId !== 1) {
      throw new BadRequestException("That WhatsApp Business Account is already connected to another brokerage");
    }
    const ours = await this.prisma.whatsAppConnection.findUnique({ where: { settingsId: 1 } });
    if (ours && ours.phoneNumberId !== phoneNumberId && byPhone) {
      throw new BadRequestException("That WhatsApp number is already connected to another brokerage");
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
      throw new BadRequestException(
        `Meta did not exchange the signup code: ${redactTokens(body?.error?.message) ?? `HTTP ${res.status}`}`,
      );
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
      throw new BadRequestException(
        "This number already has a two-step verification PIN set outside this app. Turn two-step verification off in WhatsApp Manager, then connect again.",
      );
    }
    this.log.error(`Could not register ${phoneNumberId}: ${detail}`);
    throw new ServiceUnavailableException(`Meta could not register this number: ${detail}`);
  }
}
