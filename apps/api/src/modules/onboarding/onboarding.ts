import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { randomInt } from "crypto";
import {
  DEFAULT_TEMPLATES,
  productMode,
  tokenDaysLeft,
  tokenExpiresAt,
  tokenHealth,
  tokenReminderDue,
  tokenReminderReset,
  type TokenHealth,
} from "@sabbaq/core";
import { CryptoService, v2Configured } from "../crypto/crypto.service";
import { graphApiBase, loadConfig } from "../common/config";
import { whatsappNumberCap } from "../billing/plan-limits";
import { isUniqueViolation } from "../common/prisma-errors";
import { PrismaService } from "../common/prisma.service";
import { WhatsAppService, WhatsappPermanentError, redactTokens, type WhatsappContext } from "../whatsapp/whatsapp";
import { withSystemScope, withWorkspace } from "../workspace/workspace-scope";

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
  /** Display name for a second or later number. */
  label?: string;
}

export const NUMBER_LABEL_MAX = 40;

type ConnectionRow = NonNullable<Awaited<ReturnType<PrismaService["whatsAppConnection"]["findUnique"]>>>;

/** The flagged primary, or the oldest row if none is flagged (rows written before the flag). */
export function primaryConnection<T extends { isPrimary?: boolean | null; connectedAt?: Date | string | null }>(rows: readonly T[]): T | null {
  if (!rows.length) return null;
  const flagged = rows.find((row) => row.isPrimary === true);
  if (flagged) return flagged;
  const at = (row: T) => (row.connectedAt ? new Date(row.connectedAt).getTime() : 0);
  return [...rows].sort((a, b) => at(a) - at(b))[0] ?? null;
}

/** Primary first, then by connection time. */
function orderedNumbers<T extends { isPrimary?: boolean | null; connectedAt?: Date | string | null }>(rows: readonly T[]): T[] {
  const primary = primaryConnection(rows);
  const at = (row: T) => (row.connectedAt ? new Date(row.connectedAt).getTime() : 0);
  return [...rows].sort((a, b) => (a === primary ? -1 : b === primary ? 1 : at(a) - at(b)));
}

export interface TokenReminder {
  id: string;
  workspaceId: string;
  number: string;
  daysLeft: number;
  stage: number;
  previousStage: number | null;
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
  label: string | null;
  isPrimary: boolean;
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
 * Every number on the workspace in `numbers`, primary first.
 * The primary's fields stay at the top level for one release so older screens keep working.
 */
export interface WorkspaceConnections extends ConnectionStatus {
  numbers: ConnectionStatus[];
  numberLimit: number;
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

  async status(workspaceId?: string): Promise<WorkspaceConnections> {
    const id = this.workspaceIdOrDemo(workspaceId);
    const rows = orderedNumbers(await this.numbersOf(id));
    const numbers = rows.map((row) => this.statusOf(id, row));
    return { ...(numbers[0] ?? this.statusOf(id, null)), numbers, numberLimit: await this.numberCap(id) };
  }

  private statusOf(workspaceId: string, row: ConnectionRow | null): ConnectionStatus {
    const health = this.whatsapp.healthOf(row ? workspaceId : "env");
    if (!row) {
      return {
        connected: false,
        phoneNumberId: null,
        label: null,
        isPrimary: false,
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
      label: row.label ?? null,
      isPrimary: row.isPrimary === true,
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

  private async numbersOf(workspaceId: string): Promise<ConnectionRow[]> {
    return this.prisma.whatsAppConnection.findMany({ where: { workspaceId }, orderBy: { connectedAt: "asc" } });
  }

  private async primaryOf(workspaceId: string): Promise<ConnectionRow | null> {
    return primaryConnection(await this.numbersOf(workspaceId));
  }

  /** One row by phone id, only when it belongs to this workspace. Without a phone id, the primary. */
  private async numberOf(workspaceId: string, phoneNumberId?: string | null): Promise<ConnectionRow | null> {
    const rows = await this.numbersOf(workspaceId);
    const phone = phoneNumberId?.trim();
    if (phone) return rows.find((row) => row.phoneNumberId === phone) ?? null;
    return primaryConnection(rows);
  }

  /** Numbers a workspace may connect. Demo mode keeps its single settings row. */
  async numberCap(workspaceId: string): Promise<number> {
    if (!productMode()) return 1;
    const workspace = this.prisma.workspace?.findUnique ? await this.prisma.workspace.findUnique({ where: { id: workspaceId } }) : null;
    const row = workspace as { plan?: unknown; founding?: boolean | null; billingStatus?: string | null } | null;
    return whatsappNumberCap(row?.plan, row ?? undefined);
  }

  /**
   * Live Cloud API context for one workspace.
   * Only the demo id may use the settings row or the env test token.
   * Any other id returns that workspace's connection, or null.
   * `phoneNumberId` picks the number a lead wrote to; an unknown or foreign id falls back to the primary.
   */
  async context(workspaceId: string, phoneNumberId?: string | null): Promise<WhatsappContext | null> {
    if (!workspaceId) return null;
    const rows = await this.numbersOf(workspaceId);
    const chosen = (phoneNumberId ? rows.find((row) => row.phoneNumberId === phoneNumberId) : null) ?? primaryConnection(rows);
    if (productMode()) return chosen ? this.contextFrom(workspaceId, chosen) : null;
    const scoped = chosen;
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
    return this.primaryOf(workspaceId);
  }

  async complete(input: EmbeddedSignupInput, workspaceId?: string): Promise<ConnectionStatus> {
    workspaceId = this.workspaceIdOrDemo(workspaceId);
    this.assertSignupConfigured();
    const parsed = this.parseSignup(input);
    if (parsed.phoneNumberId) await this.assertOwnedByWorkspace(parsed.phoneNumberId, parsed.wabaId, workspaceId);
    await this.assertPlanRoomBeforeMeta(workspaceId, parsed.phoneNumberId);
    const accessToken = await this.exchangeCode(parsed.code);
    const phoneNumberId = parsed.phoneNumberId || (await this.resolvePhoneNumberId(parsed.wabaId, accessToken));
    if (!parsed.phoneNumberId) await this.assertOwnedByWorkspace(phoneNumberId, parsed.wabaId, workspaceId);
    return this.activateConnection({
      workspaceId,
      phoneNumberId,
      wabaId: parsed.wabaId,
      businessId: parsed.businessId,
      label: parsed.label,
      accessToken,
      source: "embedded_signup",
      systemUser: false,
    });
  }

  /**
   * Admin path when Embedded Signup is not approved yet.
   * The system-user token is checked with debug_token, then stored with the same encryption as signup.
   */
  async connectManual(
    input: { wabaId?: string; phoneNumberId?: string; token?: string; label?: string },
    workspaceId?: string,
  ): Promise<ConnectionStatus> {
    workspaceId = this.workspaceIdOrDemo(workspaceId);
    if (!this.config.metaAppId || !this.config.whatsappAppSecret) {
      throw new ServiceUnavailableException({
        code: "signup_unavailable",
        message: "Set META_APP_ID and WHATSAPP_APP_SECRET before connecting a number",
      });
    }
    this.assertEncryption();
    const field = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const phoneNumberId = field(input?.phoneNumberId);
    const wabaId = field(input?.wabaId);
    const token = field(input?.token);
    const label = field(input?.label).replace(/\s+/g, " ");
    if (!META_ID.test(phoneNumberId) || !META_ID.test(wabaId) || token.length < 20 || token.length > 4096) {
      throw new BadRequestException({
        code: "signup_invalid",
        message: "Manual connect needs a WABA id, a phone number id, and a system-user token",
      });
    }
    if (label.length > NUMBER_LABEL_MAX) {
      throw new BadRequestException({ code: "invalid_label", field: "label", limit: NUMBER_LABEL_MAX, message: `Keep the label under ${NUMBER_LABEL_MAX} characters` });
    }
    const checked = await this.whatsapp.debugToken(token);
    if (!checked?.isValid) {
      throw new BadRequestException({ code: "credentials_rejected", message: "Meta rejected this system-user token" });
    }
    await this.assertOwnedByWorkspace(phoneNumberId, wabaId, workspaceId);
    return this.activateConnection({
      workspaceId,
      phoneNumberId,
      wabaId,
      businessId: "",
      label,
      accessToken: token,
      source: "manual",
      systemUser: true,
    });
  }

  private assertSignupConfigured() {
    if (!this.config.metaAppId || !this.config.metaEsConfigId) {
      throw new ServiceUnavailableException({ code: "signup_unavailable", message: "Embedded Signup is not configured — set META_APP_ID and META_ES_CONFIG_ID" });
    }
    if (!this.config.whatsappAppSecret) {
      throw new ServiceUnavailableException({ code: "signup_unavailable", message: "Set WHATSAPP_APP_SECRET before exchanging a signup code" });
    }
    this.assertEncryption();
  }

  private assertEncryption() {
    if (productMode() && !v2Configured()) {
      throw new ServiceUnavailableException({ code: "encryption_required", message: "Set ENCRYPTION_KEY_V2 and ENCRYPTION_SALT_V2 before connecting a number" });
    }
  }

  private parseSignup(input: EmbeddedSignupInput) {
    const field = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const phoneNumberId = field(input?.phoneNumberId);
    const wabaId = field(input?.wabaId);
    const code = field(input?.code);
    const businessId = field(input?.businessId);
    if (!META_ID.test(wabaId) || !code || code.length > 4096 || (phoneNumberId && !META_ID.test(phoneNumberId)) || (businessId && !META_ID.test(businessId))) {
      throw new BadRequestException({ code: "signup_invalid", message: "Signup needs a code and a WABA id" });
    }
    const label = field(input?.label).replace(/\s+/g, " ");
    if (label.length > NUMBER_LABEL_MAX) {
      throw new BadRequestException({ code: "invalid_label", field: "label", limit: NUMBER_LABEL_MAX, message: `Keep the label under ${NUMBER_LABEL_MAX} characters` });
    }
    return { phoneNumberId, wabaId, code, businessId, label };
  }

  /** Coexistence can finish with only a WABA id. The first phone on that WABA is the one we register. */
  private async resolvePhoneNumberId(wabaId: string, accessToken: string): Promise<string> {
    let ids: string[] = [];
    try {
      ids = await this.whatsapp.listPhoneNumberIds(wabaId, accessToken);
    } catch (err) {
      const detail = redactTokens(err instanceof Error ? err.message : "phone list failed");
      throw new BadRequestException({ code: "signup_invalid", message: `Meta did not list a phone number for this account: ${detail ?? "no number"}` });
    }
    const phoneNumberId = ids.find((id) => META_ID.test(id)) ?? "";
    if (!phoneNumberId) {
      throw new BadRequestException({ code: "signup_invalid", message: "Signup finished without a WhatsApp number. Add the number in WhatsApp Manager, then connect again." });
    }
    if (ids.length > 1) this.log.warn(`WABA ${wabaId} has ${ids.length} phone numbers; connecting ${phoneNumberId}`);
    return phoneNumberId;
  }

  private async activateConnection(input: {
    workspaceId: string;
    phoneNumberId: string;
    wabaId: string;
    businessId: string;
    label: string;
    accessToken: string;
    source: "embedded_signup" | "manual";
    systemUser: boolean;
  }): Promise<ConnectionStatus> {
    const { workspaceId, phoneNumberId, wabaId, accessToken, label } = input;
    const rows = await this.numbersOf(workspaceId);
    // Demo mode keeps one settings row, so a new number replaces it as before.
    const existing = rows.find((row) => row.phoneNumberId === phoneNumberId) ?? (productMode() ? null : primaryConnection(rows));
    if (!existing) this.assertRoomForNumber(rows, label, await this.numberCap(workspaceId));
    if (existing && label) this.assertLabelFree(rows, label, existing.id);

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

    const pin = existing?.pinEnc ? this.crypto.decrypt(existing.pinEnc) : String(randomInt(100_000, 1_000_000));
    await this.registerNumber(phoneNumberId, accessToken, pin);

    const last4 = accessToken.slice(-4);
    const data = {
      phoneNumberId,
      wabaId,
      businessId: input.businessId || null,
      accessTokenEnc: this.crypto.encrypt(accessToken),
      pinEnc: this.crypto.encrypt(pin),
      displayNumber: profile.number,
      verifiedName: profile.verifiedName,
      source: input.source,
      connectedAt: new Date(),
      tokenInvalid: false,
      tokenInvalidEmailedAt: null,
      tokenReminderStage: null,
      ...(input.systemUser ? { systemUserTokenEnc: this.crypto.encrypt(accessToken), systemUserTokenLast4: last4 } : {}),
      ...(label ? { label } : {}),
    };
    let rowId: string;
    try {
      if (existing) {
        await this.prisma.whatsAppConnection.update({ where: { id: existing.id }, data });
        rowId = existing.id;
      } else {
        const created = await this.prisma.whatsAppConnection.create({
          data: {
            settingsId: workspaceId === "demo" ? 1 : null,
            workspaceId,
            isPrimary: !rows.some((row) => row.isPrimary),
            ...data,
          },
        });
        rowId = created.id;
      }
    } catch (error) {
      if (!isUniqueViolation(error, "phoneNumberId") && !isUniqueViolation(error, "workspaceId")) throw error;
      throw new ConflictException({ code: "signup_conflict", message: "Another signup for this workspace finished at the same time. Refresh and try again." });
    }
    this.log.log(`WhatsApp ${existing ? "reconnected" : "connected"} ${phoneNumberId} for workspace ${workspaceId} via ${input.source}`);
    await this.recordTokenHealth(rowId, workspaceId, accessToken);
    return this.status(workspaceId);
  }

  /**
   * Embedded Signup spends the one-time code on the first Graph call.
   * A new number on a full plan fails here, before that exchange.
   * A reconnect of a number this workspace already has is allowed.
   * Without a phone id the cap is enforced after the number is resolved.
   */
  private async assertPlanRoomBeforeMeta(workspaceId: string, phoneNumberId: string): Promise<void> {
    if (!productMode() || !phoneNumberId) return;
    const rows = await this.numbersOf(workspaceId);
    if (rows.some((row) => row.phoneNumberId === phoneNumberId)) return;
    const cap = await this.numberCap(workspaceId);
    if (rows.length >= cap) this.planLimit(cap);
  }

  private planLimit(cap: number): never {
    throw new ForbiddenException({
      code: "plan_limit",
      field: "numbers",
      limit: cap,
      message: `Your plan allows ${cap} WhatsApp ${cap === 1 ? "number" : "numbers"}`,
    });
  }

  private assertRoomForNumber(rows: readonly ConnectionRow[], label: string, cap: number) {
    if (rows.length >= cap) this.planLimit(cap);
    if (rows.length > 0 && !label) {
      throw new BadRequestException({ code: "label_required", field: "label", message: "Name this number so your team can tell them apart" });
    }
    if (label) this.assertLabelFree(rows, label, null);
  }

  private assertLabelFree(rows: readonly ConnectionRow[], label: string, ownId: string | null) {
    const key = label.toLowerCase();
    if (rows.some((row) => row.id !== ownId && row.label?.trim().toLowerCase() === key)) {
      throw new BadRequestException({ code: "label_taken", field: "label", message: "Another number already has that name" });
    }
  }

  async setSystemUserToken(workspaceId: string, token: string, phoneNumberId?: string): Promise<{ systemUserTokenLast4: string }> {
    const clean = token.trim();
    if (clean.length < 8) throw new BadRequestException("Paste the system-user token");
    const row = await this.numberOf(workspaceId, phoneNumberId);
    if (!row) throw new BadRequestException("Connect WhatsApp before saving a system-user token");
    const checked = await this.whatsapp.debugToken(clean);
    if (!checked?.isValid) throw new BadRequestException("Meta rejected this system-user token");
    const last4 = clean.slice(-4);
    await this.prisma.whatsAppConnection.update({
      where: { id: row.id },
      data: { systemUserTokenEnc: this.crypto.encrypt(clean), systemUserTokenLast4: last4 },
    });
    await this.recordTokenHealth(row.id, workspaceId, clean);
    return { systemUserTokenLast4: last4 };
  }

  /** The number that sent is marked; without one, the primary. */
  async markTokenInvalid(workspaceId: string, phoneNumberId?: string | null) {
    if (!workspaceId || !this.prisma.whatsAppConnection?.update) return;
    const row = await this.numberOf(workspaceId, phoneNumberId);
    if (!row) return;
    await this.prisma.whatsAppConnection.update({
      where: { id: row.id },
      data: { tokenInvalid: true, tokenIsValid: false, tokenCheckedAt: new Date() },
    });
    this.log.warn(`WhatsApp token marked invalid for ${row.phoneNumberId} in workspace ${workspaceId}`);
  }

  /**
   * Claims the one owner email for this invalid token. A second caller gets null until the token is valid again.
   */
  async claimTokenInvalidEmail(workspaceId: string, phoneNumberId?: string | null): Promise<{ id: string; at: Date } | null> {
    if (!workspaceId || typeof this.prisma.whatsAppConnection?.updateMany !== "function") return null;
    const row = await this.numberOf(workspaceId, phoneNumberId);
    if (!row?.tokenInvalid) return null;
    const at = new Date();
    const claimed = await this.prisma.whatsAppConnection.updateMany({
      where: { id: row.id, tokenInvalid: true, tokenInvalidEmailedAt: null },
      data: { tokenInvalidEmailedAt: at },
    });
    return claimed.count === 1 ? { id: row.id, at } : null;
  }

  async releaseTokenInvalidEmail(claimed: { id: string; at: Date }) {
    if (typeof this.prisma.whatsAppConnection?.updateMany !== "function") return;
    await this.prisma.whatsAppConnection.updateMany({
      where: { id: claimed.id, tokenInvalidEmailedAt: claimed.at },
      data: { tokenInvalidEmailedAt: null },
    });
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
          await this.recordTokenHealth(row.id, row.workspaceId, token);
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

  /**
   * Numbers whose token crossed a reminder threshold (14, 7, 3 days) since the last mail.
   * Each returned row is already claimed by moving `tokenReminderStage`, so a second
   * scheduler instance gets nothing. Release a claim if its mail did not go out.
   */
  async claimTokenReminders(now = new Date()): Promise<TokenReminder[]> {
    const connections = this.prisma.whatsAppConnection;
    if (typeof connections?.findMany !== "function" || typeof connections.updateMany !== "function") return [];
    const rows = await withSystemScope(async () => await connections.findMany());
    const due: TokenReminder[] = [];
    for (const row of rows) {
      if (!row.workspaceId || row.tokenInvalid) continue;
      const daysLeft = tokenDaysLeft(row.tokenExpiresAt, now);
      if (tokenReminderReset(daysLeft, row.tokenReminderStage)) {
        await withWorkspace(row.workspaceId, async () =>
          await connections.updateMany({ where: { id: row.id, tokenReminderStage: row.tokenReminderStage }, data: { tokenReminderStage: null } }),
        );
        continue;
      }
      const stage = tokenReminderDue(daysLeft, row.tokenReminderStage);
      if (!stage || daysLeft === null) continue;
      const claimed = await withWorkspace(row.workspaceId, async () =>
        await connections.updateMany({
          where: { id: row.id, OR: [{ tokenReminderStage: null }, { tokenReminderStage: { gt: stage } }] },
          data: { tokenReminderStage: stage },
        }),
      );
      if (claimed.count !== 1) continue;
      due.push({
        id: row.id,
        workspaceId: row.workspaceId,
        number: row.label || row.displayNumber || row.phoneNumberId,
        daysLeft,
        stage,
        previousStage: row.tokenReminderStage ?? null,
      });
    }
    return due;
  }

  async releaseTokenReminder(reminder: TokenReminder) {
    await withWorkspace(reminder.workspaceId, async () =>
      await this.prisma.whatsAppConnection.updateMany({
        where: { id: reminder.id, tokenReminderStage: reminder.stage },
        data: { tokenReminderStage: reminder.previousStage },
      }),
    );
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

  private async recordTokenHealth(rowId: string, workspaceId: string, token: string) {
    const checked = await this.whatsapp.debugToken(token);
    const row = await this.prisma.whatsAppConnection.findUnique({ where: { id: rowId } });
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
        ...(checked.isValid ? { tokenInvalidEmailedAt: null } : {}),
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
    const row = await this.primaryOf(id);
    const ctx = await this.context(id, row?.phoneNumberId);
    if (!ctx || !row) throw new BadRequestException("Connect WhatsApp before syncing templates");
    const remote = await this.whatsapp.listMessageTemplates(row.wabaId, ctx.accessToken);
    for (const template of remote) {
      if (!template.name || !template.language) continue;
      await this.prisma.whatsAppTemplate.upsert({
        where: { workspaceId_name_language: { workspaceId: id, name: template.name, language: template.language } },
        update: { status: template.status || "UNKNOWN", category: template.category || "UTILITY", error: null },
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
    const rows = orderedNumbers(await this.numbersOf(id));
    const primary = rows[0];
    const primaryCtx = primary ? await this.context(id, primary.phoneNumberId) : null;
    if (!primaryCtx || !primary) throw new BadRequestException("Connect WhatsApp before submitting templates");
    // Templates are per WABA, so every WABA a number sends from gets them. Stored statuses are the primary's.
    const wabas = rows.filter((row, index) => rows.findIndex((other) => other.wabaId === row.wabaId) === index);
    const failed: TemplateFailure[] = [];
    for (const row of wabas) {
      const ctx = row === primary ? primaryCtx : await this.context(id, row.phoneNumberId);
      if (!ctx) continue;
      for (const template of DEFAULT_TEMPLATES) {
        try {
          const status = await this.whatsapp.createMessageTemplate(row.wabaId, ctx.accessToken, template);
          if (row !== primary) continue;
          await this.prisma.whatsAppTemplate.upsert({
            where: { workspaceId_name_language: { workspaceId: id, name: template.name, language: template.language } },
            update: { status, category: template.category, error: null },
            create: {
              workspaceId: id,
              name: template.name,
              language: template.language,
              category: template.category,
              status,
              error: null,
            },
          });
        } catch (error) {
          const message = redactTokens(error instanceof Error ? error.message : "Template was rejected") ?? "Template was rejected";
          if (TEMPLATE_EXISTS.test(message)) continue;
          this.log.warn(`Template ${template.name}/${template.language} was not submitted to WABA ${row.wabaId} for workspace ${id}: ${message}`);
          if (row === primary) {
            await this.prisma.whatsAppTemplate.upsert({
              where: { workspaceId_name_language: { workspaceId: id, name: template.name, language: template.language } },
              update: { status: "ERROR", category: template.category, error: message },
              create: {
                workspaceId: id,
                name: template.name,
                language: template.language,
                category: template.category,
                status: "ERROR",
                error: message,
              },
            });
          }
          if (!failed.some((item) => item.name === template.name && item.language === template.language)) {
            failed.push({ name: template.name, language: template.language, message });
          }
        }
      }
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

  /**
   * Removes one number (the primary when no id is given). The row is deleted even when Meta's
   * unsubscribe fails. A WABA another number still uses stays subscribed. Removing the primary
   * promotes the oldest remaining number.
   */
  async disconnect(workspaceId?: string, phoneNumberId?: string): Promise<WorkspaceConnections> {
    workspaceId = this.workspaceIdOrDemo(workspaceId);
    const rows = await this.numbersOf(workspaceId);
    const phone = phoneNumberId?.trim();
    const row = phone ? rows.find((item) => item.phoneNumberId === phone) : primaryConnection(rows);
    if (phone && !row) throw new NotFoundException({ code: "number_unknown", message: "That number is not connected to this workspace" });
    if (!row) return this.status(workspaceId);
    const remaining = rows.filter((item) => item.id !== row.id);
    if (!remaining.some((item) => item.wabaId === row.wabaId)) {
      try {
        const token = this.crypto.decrypt(row.accessTokenEnc);
        await this.whatsapp.unsubscribeAppFromWaba(row.wabaId, token);
      } catch (error) {
        const detail = redactTokens(error instanceof Error ? error.message : "unsubscribe failed");
        this.log.warn(`Could not unsubscribe WABA ${row.wabaId}: ${detail ?? "unsubscribe failed"}`);
      }
    }
    await this.prisma.whatsAppConnection.deleteMany({ where: { id: row.id, workspaceId } });
    const wasPrimary = primaryConnection(rows) === row;
    const next = wasPrimary ? primaryConnection(remaining.map((item) => ({ ...item, isPrimary: false }))) : null;
    if (next) {
      await this.prisma.whatsAppConnection.update({ where: { id: next.id }, data: { isPrimary: true } });
      this.log.log(`WhatsApp ${next.phoneNumberId} is now the primary number for workspace ${workspaceId}`);
    }
    return this.status(workspaceId);
  }

  private async assertOwnedByWorkspace(phoneNumberId: string, wabaId: string, workspaceId: string) {
    const byPhone = await withSystemScope(async () => await this.prisma.whatsAppConnection.findUnique({ where: { phoneNumberId } }));
    if (byPhone && byPhone.workspaceId !== workspaceId) {
      throw new BadRequestException({ code: "number_taken", message: "That WhatsApp number is already connected to another workspace" });
    }
    const byWaba = await withSystemScope(async () => await this.prisma.whatsAppConnection.findMany({ where: { wabaId } }));
    if (byWaba.some((row) => row.workspaceId !== workspaceId)) {
      throw new BadRequestException({ code: "waba_taken", message: "That WhatsApp Business Account is already connected to another workspace" });
    }
  }

  private async exchangeCode(code: string): Promise<string> {
    const url = new URL(`${graphApiBase()}/${this.config.whatsappGraphVersion}/oauth/access_token`);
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
    const res = await fetch(`${graphApiBase()}/${this.config.whatsappGraphVersion}/${phoneNumberId}/register`, {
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
