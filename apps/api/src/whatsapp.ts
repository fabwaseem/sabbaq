import { createHmac, timingSafeEqual } from "crypto";
import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { clampTitle, templateComponents, type Outbound } from "@sabbaq/core";
import { loadConfig } from "./config";
import { toWhatsappNumber } from "./phone";

/**
 * Meta error codes worth reacting to rather than merely logging.
 *
 * Ported from Banowi's WhatsappApiClient.
 * @see https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
 */
export const META_ERROR = {
  AUTH: 190,
  RATE_LIMIT: 130_429,
  OUTSIDE_WINDOW: 131_047,
  HEALTHY_ECOSYSTEM: 131_049,
  UNDELIVERABLE: 131_026,
  TEMPLATE_NOT_FOUND: 132_001,
  TEMPLATE_PAUSED: 132_015,
  TEMPLATE_DISABLED: 132_016,
} as const;

/** These codes are final. The client must not retry them. */
export function terminalMetaCode(code: number | undefined): boolean {
  return (
    code === META_ERROR.OUTSIDE_WINDOW ||
    code === META_ERROR.HEALTHY_ECOSYSTEM ||
    code === META_ERROR.UNDELIVERABLE ||
    code === META_ERROR.TEMPLATE_NOT_FOUND ||
    code === META_ERROR.TEMPLATE_PAUSED ||
    code === META_ERROR.TEMPLATE_DISABLED
  );
}

export const COEXISTENCE_FIELDS = [
  "messages",
  "history",
  "smb_app_state_sync",
  "smb_message_echoes",
] as const;

export class WhatsappPermanentError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly details?: string,
  ) {
    super(message);
    this.name = "WhatsappPermanentError";
  }
}

export class WhatsappUnauthorizedError extends WhatsappPermanentError {
  constructor(readonly brokerageId: string) {
    super(META_ERROR.AUTH, `Meta rejected the WhatsApp token for brokerage ${brokerageId}`);
    this.name = "WhatsappUnauthorizedError";
  }
}

export interface WhatsappContext {
  brokerageId: string;
  phoneNumberId: string;
  accessToken: string;
  label: string;
}

export interface SendResult {
  waMessageId: string | null;
}

interface MetaErrorBody {
  error?: {
    code?: number;
    message?: string;
    error_data?: { details?: string };
  };
}

interface LineState {
  failureCount: number;
  circuitOpenUntil: number;
  throttledUntil: number;
}

const GRAPH_BASE = "https://graph.facebook.com";
const MAX_BUTTONS = 3;
const MAX_BUTTON_TITLE = 20;
const MAX_INTERACTIVE_BODY = 1024;

/**
 * Cloud API client used only for conversations that arrived on WhatsApp.
 *
 * The phone simulator never constructs a context and never calls these
 * methods. Failure state is per brokerage, as in Banowi, so one expired
 * token cannot open the breaker for every other line.
 */
@Injectable()
export class WhatsAppService {
  private readonly log = new Logger(WhatsAppService.name);
  private readonly config = loadConfig();
  private readonly state = new Map<string, LineState>();
  private static readonly FAILURE_THRESHOLD = 5;
  private static readonly COOLDOWN_MS = 30_000;
  private static readonly MAX_ATTEMPTS = 3;

  /** Env token path. A connected brokerage is reported separately by onboarding. */
  get configured(): boolean {
    return Boolean(this.config.whatsappToken && this.config.whatsappPhoneNumberId);
  }

  verify(mode?: string, token?: string): boolean {
    return mode === "subscribe" && !!token && token === this.config.whatsappVerifyToken;
  }

  signatureOk(rawBody: Buffer, header?: string): boolean {
    if (!this.config.whatsappAppSecret || !header) return false;
    const digest = createHmacHex(this.config.whatsappAppSecret, rawBody);
    const expected = `sha256=${digest}`;
    return safeEqual(expected, header);
  }

  /** Test-number credentials from the environment, when no connection row exists. */
  envContext(): WhatsappContext | null {
    if (!this.configured) return null;
    return {
      brokerageId: "env",
      phoneNumberId: this.config.whatsappPhoneNumberId,
      accessToken: this.config.whatsappToken,
      label: "env token",
    };
  }

  healthOf(brokerageId: string): { circuitOpen: boolean; throttled: boolean } {
    const state = this.state.get(brokerageId);
    return {
      circuitOpen: Boolean(state && Date.now() < state.circuitOpenUntil),
      throttled: Boolean(state && Date.now() < state.throttledUntil),
    };
  }

  async sendOutbound(ctx: WhatsappContext, to: string, message: Outbound): Promise<string> {
    const recipient = toWhatsappNumber(to, "AE") ?? to.replace(/\D/g, "");
    if (message.interactive?.kind === "buttons") {
      const result = await this.sendButtons(ctx, recipient, message.text, message.interactive.buttons);
      return result.waMessageId ?? `wa_${Date.now()}`;
    }
    if (message.interactive?.kind === "list") {
      const result = await this.sendList(ctx, recipient, message);
      return result.waMessageId ?? `wa_${Date.now()}`;
    }
    const result = await this.sendText(ctx, recipient, message.text);
    return result.waMessageId ?? `wa_${Date.now()}`;
  }

  async sendText(ctx: WhatsappContext, to: string, text: string): Promise<SendResult> {
    const parts = splitMessage(text);
    let last: SendResult = { waMessageId: null };
    for (const part of parts) {
      last = await this.sendMessage(ctx, {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { body: part, preview_url: false },
      });
    }
    return last;
  }

  async sendButtons(
    ctx: WhatsappContext,
    to: string,
    body: string,
    buttons: Array<{ id: string; title: string }>,
  ): Promise<SendResult> {
    const usable = buttons.slice(0, MAX_BUTTONS).map((button) => ({
      type: "reply" as const,
      reply: { id: button.id.slice(0, 256), title: clampTitle(button.title, MAX_BUTTON_TITLE) },
    }));
    if (usable.length === 0) throw new Error("An interactive message needs at least one button");
    return this.sendMessage(ctx, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: body.slice(0, MAX_INTERACTIVE_BODY) },
        action: { buttons: usable },
      },
    });
  }

  async sendList(ctx: WhatsappContext, to: string, message: Outbound): Promise<SendResult> {
    const list = message.interactive;
    if (list?.kind !== "list") throw new Error("Expected a list message");
    return this.sendMessage(ctx, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: message.text.slice(0, MAX_INTERACTIVE_BODY) },
        action: {
          button: clampTitle(list.button, MAX_BUTTON_TITLE),
          sections: list.sections.map((section) => ({
            title: clampTitle(section.title, 24),
            rows: section.rows.slice(0, 10).map((row) => ({
              id: row.id.slice(0, 200),
              title: clampTitle(row.title, 24),
              description: row.description ? clampTitle(row.description, 72) : undefined,
            })),
          })),
        },
      },
    });
  }

  async download(ctx: WhatsappContext, mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const metaRes = await fetch(`${this.base()}/${mediaId}`, {
      headers: { Authorization: `Bearer ${ctx.accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!metaRes.ok) throw await this.toError(ctx, metaRes.status, await metaRes.text());
    const meta = (await metaRes.json()) as { url: string; mime_type: string };
    const fileRes = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${ctx.accessToken}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!fileRes.ok) throw new Error(`WhatsApp media download failed: ${fileRes.status}`);
    return { buffer: Buffer.from(await fileRes.arrayBuffer()), mimeType: meta.mime_type };
  }

  async debugToken(inputToken: string): Promise<{ isValid: boolean; expiresAt: Date | null; scopes: string } | null> {
    if (!this.config.metaAppId || !this.config.whatsappAppSecret || !inputToken) return null;
    const proof = createHmac("sha256", this.config.whatsappAppSecret).update(inputToken).digest("hex");
    const url = new URL(`${this.base()}/debug_token`);
    url.searchParams.set("input_token", inputToken);
    url.searchParams.set("appsecret_proof", proof);
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${this.config.metaAppId}|${this.config.whatsappAppSecret}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return null;
      const body = (await res.json().catch(() => null)) as { data?: { is_valid?: boolean; expires_at?: number; scopes?: string[] } } | null;
      if (!body?.data) return null;
      const expiresAt = body.data.expires_at ? new Date(body.data.expires_at * 1000) : null;
      return {
        isValid: Boolean(body.data.is_valid),
        expiresAt,
        scopes: (body.data.scopes ?? []).join(" "),
      };
    } catch {
      return null;
    }
  }

  async verifyNumber(
    phoneNumberId: string,
    accessToken: string,
  ): Promise<{ number: string; verifiedName: string | null }> {
    const res = await fetch(`${this.base()}/${phoneNumberId}?fields=display_phone_number,verified_name`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = safeJson(await res.text());
      throw new WhatsappPermanentError(
        body?.error?.code ?? res.status,
        redactTokens(body?.error?.message) ?? `Meta rejected these credentials (HTTP ${res.status})`,
      );
    }
    const body = (await res.json()) as { display_phone_number?: string; verified_name?: string };
    return { number: body.display_phone_number ?? "", verifiedName: body.verified_name ?? null };
  }

  /** Coexistence finish events often include only the WABA id. */
  async listPhoneNumberIds(wabaId: string, accessToken: string): Promise<string[]> {
    const res = await fetch(`${this.base()}/${wabaId}/phone_numbers?fields=id,display_phone_number`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = safeJson(await res.text());
      throw new WhatsappPermanentError(
        body?.error?.code ?? res.status,
        redactTokens(body?.error?.message) ?? `Meta did not list phone numbers (HTTP ${res.status})`,
      );
    }
    const body = (await res.json()) as { data?: Array<{ id?: string }> };
    return (body.data ?? []).map((row) => row.id ?? "").filter(Boolean);
  }

  /**
   * Subscribes this app to the brokerage WABA, including coexistence fields.
   *
   * Banowi subscribed the app and relied on the app dashboard for field
   * selection. The lead desk also asks for history, contact sync, and message
   * echoes so an agent reply from the WhatsApp Business app is visible here.
   */
  /** Best-effort. The caller logs and continues when Meta refuses. */
  async unsubscribeAppFromWaba(wabaId: string, accessToken: string): Promise<void> {
    const res = await fetch(`${this.base()}/${wabaId}/subscribed_apps`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return;
    const body = safeJson(await res.text());
    const detail = redactTokens(body?.error?.message) ?? `HTTP ${res.status}`;
    throw new WhatsappPermanentError(body?.error?.code ?? res.status, detail);
  }

  async sendTemplate(
    ctx: WhatsappContext,
    to: string,
    name: string,
    language: string,
    params: string[] = [],
  ): Promise<string> {
    const recipient = toWhatsappNumber(to, "AE") ?? to.replace(/\D/g, "");
    const result = await this.sendMessage(ctx, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "template",
      template: {
        name,
        language: { code: language },
        ...(params.length
          ? { components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] }
          : {}),
      },
    });
    return result.waMessageId ?? `wa_${Date.now()}`;
  }

  /** Call only after subscribeAppToWaba. Meta ignores the override if it arrives first. */
  async overrideCallback(wabaId: string, accessToken: string, callbackUrl: string, verifyToken: string): Promise<void> {
    const res = await fetch(`${this.base()}/${wabaId}/subscribed_apps`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ override_callback_uri: callbackUrl, verify_token: verifyToken }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return;
    const body = safeJson(await res.text());
    const detail = redactTokens(body?.error?.message) ?? `HTTP ${res.status}`;
    throw new WhatsappPermanentError(body?.error?.code ?? res.status, detail);
  }

  async listMessageTemplates(wabaId: string, accessToken: string): Promise<Array<{ name: string; language: string; status: string; category: string }>> {
    const res = await fetch(`${this.base()}/${wabaId}/message_templates?limit=100`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const body = safeJson(await res.text());
      throw new WhatsappPermanentError(body?.error?.code ?? res.status, redactTokens(body?.error?.message) ?? `HTTP ${res.status}`);
    }
    const body = (await res.json()) as { data?: Array<{ name?: string; language?: string; status?: string; category?: string }> };
    return (body.data ?? []).map((row) => ({
      name: row.name ?? "",
      language: row.language ?? "",
      status: row.status ?? "",
      category: row.category ?? "",
    }));
  }

  async createMessageTemplate(
    wabaId: string,
    accessToken: string,
    template: { name: string; language: string; category: string; body: string; example?: string[] },
  ): Promise<string> {
    const res = await fetch(`${this.base()}/${wabaId}/message_templates`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: template.name,
        language: template.language,
        category: template.category,
        components: templateComponents(template),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => null)) as { status?: string; error?: { code?: number; message?: string } } | null;
    if (!res.ok) {
      throw new WhatsappPermanentError(body?.error?.code ?? res.status, redactTokens(body?.error?.message) ?? `HTTP ${res.status}`);
    }
    return body?.status ?? "PENDING";
  }

  async subscribeAppToWaba(wabaId: string, accessToken: string): Promise<void> {
    const res = await fetch(`${this.base()}/${wabaId}/subscribed_apps`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ subscribed_fields: [...COEXISTENCE_FIELDS] }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return;
    const body = safeJson(await res.text());
    const detail = redactTokens(body?.error?.message) ?? `HTTP ${res.status}`;
    this.log.error(`Could not subscribe to WABA ${wabaId}: ${detail}`);
    throw new WhatsappPermanentError(body?.error?.code ?? res.status, detail);
  }

  private async sendMessage(ctx: WhatsappContext, body: Record<string, unknown>): Promise<SendResult> {
    const response = await this.post(ctx, `${ctx.phoneNumberId}/messages`, body);
    const messages = (response as { messages?: Array<{ id?: string }> }).messages;
    return { waMessageId: messages?.[0]?.id ?? null };
  }

  private async post(
    ctx: WhatsappContext,
    path: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const state = this.stateFor(ctx.brokerageId);
    if (Date.now() < state.circuitOpenUntil) {
      throw new ServiceUnavailableException(`WhatsApp circuit breaker open for ${ctx.label}`);
    }
    if (Date.now() < state.throttledUntil) {
      await sleep(state.throttledUntil - Date.now());
    }
    for (let attempt = 1; attempt <= WhatsAppService.MAX_ATTEMPTS; attempt++) {
      try {
        const res = await fetch(`${this.base()}/${path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ctx.accessToken}`,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) {
          state.failureCount = 0;
          return (await res.json()) as Record<string, unknown>;
        }
        const error = await this.toError(ctx, res.status, await res.text());
        if (error instanceof WhatsappPermanentError) throw error;
        if (res.status === 429 || isCode(error, META_ERROR.RATE_LIMIT)) {
          const backoff = 2_000 * attempt;
          state.throttledUntil = Date.now() + backoff;
          await sleep(backoff);
          continue;
        }
        throw error;
      } catch (err) {
        if (err instanceof WhatsappPermanentError) throw err;
        this.log.warn(`WhatsApp request failed for ${ctx.label} (attempt ${attempt}): ${(err as Error).message}`);
        if (attempt === WhatsAppService.MAX_ATTEMPTS) {
          state.failureCount++;
          if (state.failureCount >= WhatsAppService.FAILURE_THRESHOLD) {
            state.circuitOpenUntil = Date.now() + WhatsAppService.COOLDOWN_MS;
            state.failureCount = 0;
            this.log.error(`WhatsApp circuit breaker opened for ${ctx.label}`);
          }
          throw err;
        }
        await sleep(500 * attempt);
      }
    }
    throw new ServiceUnavailableException("WhatsApp request exhausted retries");
  }

  private async toError(ctx: WhatsappContext, status: number, raw: string): Promise<Error> {
    const body = safeJson(raw);
    const code = body?.error?.code;
    const message = redactTokens(body?.error?.message) ?? `WhatsApp API ${status}`;
    const details = redactTokens(body?.error?.error_data?.details);
    if (code === META_ERROR.AUTH || status === 401) return new WhatsappUnauthorizedError(ctx.brokerageId);
    if (terminalMetaCode(code)) {
      return new WhatsappPermanentError(code!, message, details);
    }
    if (status >= 400 && status < 500 && status !== 429) {
      return new WhatsappPermanentError(code ?? status, message, details);
    }
    return new Error(`${message}${details ? ` — ${details}` : ""}`);
  }

  private stateFor(brokerageId: string): LineState {
    let state = this.state.get(brokerageId);
    if (!state) {
      state = { failureCount: 0, circuitOpenUntil: 0, throttledUntil: 0 };
      this.state.set(brokerageId, state);
    }
    return state;
  }

  private base(): string {
    return `${GRAPH_BASE}/${this.config.whatsappGraphVersion}`;
  }
}

function isCode(error: Error, code: number): boolean {
  return error instanceof WhatsappPermanentError && error.code === code;
}

export function redactTokens(message: string | undefined): string | undefined {
  if (!message) return message;
  return message.replace(/\bEAA[A-Za-z0-9_-]+/g, "[redacted]").replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]");
}

function safeJson(raw: string): MetaErrorBody | null {
  try {
    return JSON.parse(raw) as MetaErrorBody;
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function splitMessage(text: string, limit = 4_000): string[] {
  if (text.length <= limit) return [text];
  const parts: string[] = [];
  let remaining = text;
  while (remaining.length > limit) {
    const cut = remaining.lastIndexOf("\n", limit);
    const index = cut > limit / 2 ? cut : limit;
    parts.push(remaining.slice(0, index));
    remaining = remaining.slice(index).trimStart();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

function createHmacHex(secret: string, payload: Buffer): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
