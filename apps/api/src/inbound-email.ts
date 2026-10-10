import { createHmac, timingSafeEqual } from "crypto";
import { Injectable, Logger, Optional } from "@nestjs/common";
import {
  INBOUND_EMAIL_MAX_BYTES,
  inboundRecipients,
  parseInboundRecipient,
  parsePortalEmail,
  portalIntroSendAt,
  productMode,
  readInboundBody,
  type PortalLeadFields,
} from "@sabbaq/core";
import { Prisma } from "@prisma/client";
import { DeskService } from "./desk.service";
import { PrismaService } from "./prisma.service";
import { withSystemScope, withWorkspace } from "./workspace-scope";

const ON = new Set(["1", "true", "yes", "on"]);
const SVIX_TOLERANCE_SECONDS = 5 * 60;

export function inboundEmailEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return ON.has((env.INBOUND_EMAIL_ENABLED ?? "").trim().toLowerCase());
}

export function inboundEmailActive(env: NodeJS.ProcessEnv = process.env): boolean {
  return productMode(env) && inboundEmailEnabled(env);
}

export function signInboundBody(secret: string, body: Buffer): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function verifySabbaqSignature(body: Buffer, header: string | undefined, secret: string): boolean {
  if (!secret || !header) return false;
  const presented = header.trim().replace(/^sha256=/i, "");
  if (!/^[a-f0-9]{64}$/i.test(presented)) return false;
  const expected = signInboundBody(secret, body);
  const left = Buffer.from(presented, "hex");
  const right = Buffer.from(expected, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Resend signs with Svix. The same INBOUND_EMAIL_SECRET is the whsec key. */
export function verifySvixSignature(
  body: Buffer,
  headers: { id?: string; timestamp?: string; signature?: string },
  secret: string,
  nowSeconds = Date.now() / 1000,
): boolean {
  if (!secret || !headers.id || !headers.timestamp || !headers.signature) return false;
  const timestamp = Number(headers.timestamp);
  if (!Number.isFinite(timestamp) || Math.abs(nowSeconds - timestamp) > SVIX_TOLERANCE_SECONDS) return false;
  const key = svixKey(secret);
  if (!key) return false;
  const signed = `${headers.id}.${headers.timestamp}.${body.toString("utf8")}`;
  const expected = createHmac("sha256", key).update(signed).digest("base64");
  return headers.signature.split(" ").some((part) => {
    const value = part.startsWith("v1,") ? part.slice(3) : "";
    if (!value || value.length !== expected.length) return false;
    return timingSafeEqual(Buffer.from(value), Buffer.from(expected));
  });
}

export function inboundSignatureOk(
  body: Buffer,
  headers: { sabbaq?: string; svixId?: string; svixTimestamp?: string; svixSignature?: string },
  secret: string,
  nowSeconds = Date.now() / 1000,
): boolean {
  if (!secret) return false;
  if (headers.sabbaq) return verifySabbaqSignature(body, headers.sabbaq, secret);
  if (headers.svixSignature) {
    return verifySvixSignature(
      body,
      { id: headers.svixId, timestamp: headers.svixTimestamp, signature: headers.svixSignature },
      secret,
      nowSeconds,
    );
  }
  return false;
}

function svixKey(secret: string): Buffer | null {
  const raw = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  try {
    const key = Buffer.from(raw, "base64");
    return key.length >= 8 ? key : null;
  } catch {
    return null;
  }
}

export interface PortalLeadRequest extends PortalLeadFields {
  workspaceId: string;
  receivedAt: Date;
  inboundEmailId: string;
  deferSend: boolean;
}

export interface PortalLeadResult {
  conversationId: string | null;
  status: string;
  retryAt: Date | null;
}

export interface PortalLeadDesk {
  acceptPortalLead(input: PortalLeadRequest): Promise<PortalLeadResult>;
}

export interface InboundMailRow {
  id: string;
  workspaceId: string | null;
  messageId: string;
  fromAddress: string;
  subject: string;
  textBody: string;
  status: string;
  receivedAt: Date;
  nextAttemptAt: Date;
}

export interface InboundInsert {
  workspaceId: string | null;
  messageId: string;
  toAddress: string;
  fromAddress: string;
  subject: string;
  textBody: string;
  rawBytes: number;
  strippedAttachments: number;
  receivedAt: Date;
}

export interface InboundStore {
  workspaceForAddress(slug: string, token: string): Promise<{ id: string; portalEmailEnabled: boolean } | null>;
  insert(row: InboundInsert): Promise<{ id: string; duplicate: boolean }>;
  mark(id: string, patch: Record<string, unknown>): Promise<void>;
  claim(id: string): Promise<InboundMailRow | null>;
  portalEnabled(workspaceId: string): Promise<boolean>;
}

export interface InboundSchedule {
  enqueue(id: string, at: Date): Promise<void>;
}

@Injectable()
export class InboundEmailService {
  private readonly log = new Logger(InboundEmailService.name);
  private schedule: InboundSchedule | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly desk?: DeskService,
  ) {}

  attach(schedule: InboundSchedule | null): void {
    this.schedule = schedule;
  }

  async accept(body: Buffer, contentType: string): Promise<{ status: number }> {
    if (!inboundEmailActive()) return { status: 404 };
    if (body.length > INBOUND_EMAIL_MAX_BYTES) return { status: 413 };
    const read = readInboundBody(body.toString("utf8"), contentType);
    if ("error" in read) return { status: read.error === "too_large" ? 413 : 400 };
    const store = new PrismaInboundStore(this.prisma);
    const recipient = read.to.map((value) => parseInboundRecipient(value)).find((value) => value) ?? null;
    const workspace = recipient ? await store.workspaceForAddress(recipient.slug, recipient.token) : null;
    const inserted = await store.insert({
      workspaceId: workspace?.id ?? null,
      messageId: read.messageId,
      toAddress: read.to.join(", ").slice(0, 500),
      fromAddress: read.from,
      subject: read.subject,
      textBody: read.text,
      rawBytes: body.length,
      strippedAttachments: read.strippedAttachments,
      receivedAt: new Date(),
    });
    if (inserted.duplicate) return { status: 200 };
    if (!workspace) {
      await store.mark(inserted.id, { status: "done", parseStatus: "unparsed", processedAt: new Date(), lastError: "unknown_recipient" });
      return { status: 200 };
    }
    if (!workspace.portalEmailEnabled) {
      await store.mark(inserted.id, { status: "held", processedAt: new Date(), lastError: "portal_email_disabled" });
      return { status: 200 };
    }
    await this.schedule?.enqueue(inserted.id, new Date());
    return { status: 200 };
  }

  async process(id: string, now = new Date()): Promise<{ retryAt: Date | null }> {
    if (!this.desk || !inboundEmailActive()) return { retryAt: null };
    const store = new PrismaInboundStore(this.prisma);
    const row = await store.claim(id);
    if (!row) return { retryAt: null };
    if (!row.workspaceId) {
      await store.mark(id, { status: "done", parseStatus: "unparsed", processedAt: now });
      return { retryAt: null };
    }
    const enabled = await store.portalEnabled(row.workspaceId);
    if (!enabled) {
      await store.mark(id, { status: "held", processedAt: now, lastError: "portal_email_disabled" });
      return { retryAt: null };
    }
    const parsed = parsePortalEmail({ subject: row.subject, text: row.textBody, from: row.fromAddress });
    if (!parsed.ok) {
      await store.mark(id, { status: "done", parseStatus: "unparsed", processedAt: now, portal: null });
      return { retryAt: null };
    }
    const quiet = portalIntroSendAt(now);
    const result = await this.desk.acceptPortalLead({
      ...parsed.lead,
      workspaceId: row.workspaceId,
      receivedAt: row.receivedAt,
      inboundEmailId: row.id,
      deferSend: quiet.deferred,
    });
    const parseStatus = parsed.lead.confidence === "low" ? "low_confidence" : "parsed";
    if (result.retryAt) {
      await store.mark(id, {
        status: "pending",
        parseStatus,
        portal: parsed.lead.portal,
        parsed: parsed.lead as unknown as Prisma.InputJsonValue,
        conversationId: result.conversationId,
        nextAttemptAt: result.retryAt,
        lastError: null,
      });
      return { retryAt: result.retryAt };
    }
    await store.mark(id, {
      status: "done",
      parseStatus,
      portal: parsed.lead.portal,
      parsed: parsed.lead as unknown as Prisma.InputJsonValue,
      conversationId: result.conversationId,
      processedAt: now,
      lastError: result.status === "sent" || result.status === "draft" || result.status === "attached" ? null : result.status,
    });
    return { retryAt: null };
  }

  /** A crash after claim leaves the row processing. Put it back, or stop after five attempts. */
  async release(id: string, error: string): Promise<boolean> {
    return withSystemScope(async () => {
      if (typeof this.prisma.inboundEmail?.findUnique !== "function") return false;
      const row = await this.prisma.inboundEmail.findUnique({ where: { id } });
      if (!row || row.status !== "processing") return false;
      const message = error.slice(0, 300);
      if (row.attempts >= 5) {
        await this.prisma.inboundEmail.update({
          where: { id },
          data: { status: "dead", lastError: message, processedAt: new Date() },
        });
        return false;
      }
      await this.prisma.inboundEmail.update({
        where: { id },
        data: { status: "pending", lastError: message, nextAttemptAt: new Date(Date.now() + 30_000) },
      });
      return true;
    });
  }

  /** Pending rows whose quiet-hours delay has elapsed. Safe to call from the scheduler. */
  async sweepDue(now = new Date()): Promise<void> {
    if (!this.schedule || !inboundEmailActive()) return;
    const ids = await withSystemScope(async () => {
      if (typeof this.prisma.inboundEmail?.findMany !== "function") return [] as string[];
      const rows = await this.prisma.inboundEmail.findMany({
        where: { status: "pending", nextAttemptAt: { lte: now } },
        select: { id: true },
        take: 50,
        orderBy: { nextAttemptAt: "asc" },
      });
      return rows.map((row) => row.id);
    });
    for (const id of ids) await this.schedule.enqueue(id, now);
  }
}

export class PrismaInboundStore implements InboundStore {
  constructor(private readonly prisma: PrismaService) {}

  async workspaceForAddress(slug: string, token: string): Promise<{ id: string; portalEmailEnabled: boolean } | null> {
    return withSystemScope(async () => {
      const row = await this.prisma.workspace.findFirst({
        where: { slug, inboundEmailToken: token },
        select: { id: true, portalEmailEnabled: true },
      });
      return row ? { id: row.id, portalEmailEnabled: row.portalEmailEnabled === true } : null;
    });
  }

  async insert(row: InboundInsert): Promise<{ id: string; duplicate: boolean }> {
    return withSystemScope(async () => {
      try {
        const created = await this.prisma.inboundEmail.create({
          data: {
            workspaceId: row.workspaceId,
            messageId: row.messageId,
            toAddress: row.toAddress,
            fromAddress: row.fromAddress,
            subject: row.subject,
            textBody: row.textBody,
            rawBytes: row.rawBytes,
            strippedAttachments: row.strippedAttachments,
            receivedAt: row.receivedAt,
            status: "pending",
          },
        });
        return { id: created.id, duplicate: false };
      } catch (error) {
        if (!isUnique(error)) throw error;
        return { id: "", duplicate: true };
      }
    });
  }

  async mark(id: string, patch: Record<string, unknown>): Promise<void> {
    await withSystemScope(async () => {
      await this.prisma.inboundEmail.update({ where: { id }, data: patch });
    });
  }

  async claim(id: string): Promise<InboundMailRow | null> {
    return withSystemScope(async () => {
      const claimed = await this.prisma.inboundEmail.updateMany({
        where: { id, status: "pending", nextAttemptAt: { lte: new Date() } },
        data: { status: "processing", attempts: { increment: 1 } },
      });
      if (claimed.count !== 1) return null;
      const row = await this.prisma.inboundEmail.findUnique({ where: { id } });
      if (!row) return null;
      return {
        id: row.id,
        workspaceId: row.workspaceId,
        messageId: row.messageId,
        fromAddress: row.fromAddress,
        subject: row.subject,
        textBody: row.textBody,
        status: row.status,
        receivedAt: row.receivedAt,
        nextAttemptAt: row.nextAttemptAt,
      };
    });
  }

  async portalEnabled(workspaceId: string): Promise<boolean> {
    return withWorkspace(workspaceId, async () => {
      const row = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { portalEmailEnabled: true } });
      return row?.portalEmailEnabled === true;
    });
  }
}

function isUnique(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { code?: string }).code === "P2002");
}

export function recipientMatches(values: string[], slug: string, token: string): boolean {
  return inboundRecipients(values.join(",")).some((value) => {
    const parsed = parseInboundRecipient(value);
    return parsed?.slug === slug && parsed.token === token;
  });
}
