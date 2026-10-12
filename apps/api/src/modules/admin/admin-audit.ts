import { AUDIT_ACTIONS, type AuditAction } from "../common/audit";

export const AUDIT_PAGE_SIZES = [25, 50, 100] as const;

export interface AuditListRow {
  id: string;
  actorEmail: string;
  action: string;
  workspaceId: string | null;
  targetId: string | null;
  ip: string | null;
  createdAt: Date;
}

export interface AuditListQuery {
  action?: string;
  actor?: string;
  workspaceId?: string;
  page: number;
  pageSize: number;
}

export interface AuditListStore {
  auditEvent?: {
    findMany: (args: {
      where: AuditWhere;
      orderBy: { createdAt: "desc" };
      skip: number;
      take: number;
    }) => Promise<AuditListRow[]>;
    count: (args: { where: AuditWhere }) => Promise<number>;
  };
}

export interface AuditWhere {
  action?: string;
  actorEmail?: string;
  workspaceId?: string;
}

export function parseAuditListQuery(input: { action?: string; actor?: string; workspaceId?: string; page?: string; pageSize?: string }): AuditListQuery {
  const action = (input.action ?? "").trim();
  const actor = (input.actor ?? "").trim().toLowerCase();
  const workspaceId = (input.workspaceId ?? "").trim();
  const page = Math.max(1, Number(input.page) || 1);
  const size = Number(input.pageSize);
  const pageSize = (AUDIT_PAGE_SIZES as readonly number[]).includes(size) ? size : 25;
  return {
    ...(action && (AUDIT_ACTIONS as readonly string[]).includes(action) ? { action } : {}),
    ...(actor ? { actor } : {}),
    ...(workspaceId ? { workspaceId } : {}),
    page: Number.isSafeInteger(page) ? page : 1,
    pageSize,
  };
}

export function auditWhere(query: AuditListQuery): AuditWhere {
  return {
    ...(query.action ? { action: query.action } : {}),
    ...(query.actor ? { actorEmail: query.actor } : {}),
    ...(query.workspaceId ? { workspaceId: query.workspaceId } : {}),
  };
}

export async function listAdminAudit(store: AuditListStore, query: AuditListQuery): Promise<{ rows: AuditListRow[]; total: number }> {
  const events = store.auditEvent;
  if (!events) return { rows: [], total: 0 };
  const where = auditWhere(query);
  const [rows, total] = await Promise.all([
    events.findMany({ where, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    events.count({ where }),
  ]);
  return { rows, total };
}

export function isAuditAction(value: string): value is AuditAction {
  return (AUDIT_ACTIONS as readonly string[]).includes(value);
}

/** Failure rows name the reason only. The password never enters meta. */
export function adminLoginFailureMeta(): { reason: string } {
  return { reason: "rejected" };
}
