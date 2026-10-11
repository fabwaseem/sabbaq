import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "./prisma.service";

export const AUDIT_ACTIONS = [
  "workspace.create",
  "invite.owner",
  "webhook.retry",
  "impersonate.start",
  "impersonate.exit",
  "legal.accept",
  "billing.refund",
  "export.csv",
  "admin.login",
  "admin.login_failed",
  "flag.set",
  "workspace.suspend",
  "workspace.founding",
  "workspace.resume",
  "workspace.trial_extend",
  "workspace.plan",
  "workspace.live",
  "workspace.shadow",
  "billing.credit",
  "workspace.onboarding_reset",
  "whatsapp.templates_sync",
  "whatsapp.token_reminder_reset",
  "workspace.note",
  "workspace.tag",
  "workspace.export",
  "workspace.delete",
  "workspace.delete_cancel",
  "user.verify",
  "user.reset",
  "user.revoke",
  "user.disable",
  "user.enable",
  "user.role",
  "invite.revoke",
  "message.retry",
  "whatsapp.templates_submit",
  "whatsapp.manual_connect",
  "ai.config",
  "ai.prompt",
  "ai.flag",
  "ai.cap",
  "ai.reprocess",
  "billing.activated",
  "billing.canceled",
  "billing.charge_retry",
  "billing.reconcile",
  "sales.status",
  "sales.note",
  "sales.task",
  "site.indexnow",
  "comms.announce",
  "system.job_retry",
  "system.backup_attested",
  "settings.put",
  "report.send",
  "compliance.request",
  "compliance.retention",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditInput {
  actorEmail: string;
  action: AuditAction;
  workspaceId?: string | null;
  targetId?: string | null;
  ip?: string | null;
  meta?: Record<string, string | number | boolean | null>;
}

const META_DENY = /token|password|secret|phone|body|text|code|link/i;
const IP_MAX = 64;
const META_VALUE_MAX = 200;

/** Drops keys that could carry a credential or lead data, and caps value length. */
export function safeAuditMeta(
  meta: AuditInput["meta"],
): Record<string, string | number | boolean | null> | undefined {
  if (!meta) return undefined;
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (META_DENY.test(key)) continue;
    out[key] = typeof value === "string" ? value.slice(0, META_VALUE_MAX) : value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Only characters that appear in IPv4 and IPv6 literals. Anything else is dropped. */
export function cleanIp(value: string | undefined | null): string | null {
  const ip = value?.trim() ?? "";
  if (!ip || ip.length > IP_MAX || !/^[0-9a-f.:]+$/i.test(ip)) return null;
  return ip;
}

export interface AuditStore {
  auditEvent: { create(args: { data: Prisma.AuditEventCreateInput }): Promise<unknown> };
}

@Injectable()
export class AuditLog {
  constructor(private readonly prisma: PrismaService) {}

  /** Throws when the insert fails. Callers decide whether the action may proceed without a row. */
  async record(input: AuditInput, store: AuditStore = this.prisma): Promise<void> {
    const meta = safeAuditMeta(input.meta);
    await store.auditEvent.create({
      data: {
        actorEmail: input.actorEmail.trim().toLowerCase(),
        action: input.action,
        workspaceId: input.workspaceId?.trim() || null,
        targetId: input.targetId?.trim() || null,
        ip: cleanIp(input.ip),
        ...(meta ? { meta } : {}),
      },
    });
  }
}
