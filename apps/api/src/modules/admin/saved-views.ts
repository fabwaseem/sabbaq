import { BadRequestException } from "@nestjs/common";
import type { AuditInput } from "../common/audit";

export const EXPORT_ROW_CAP = 5_000;
const NAME_MAX = 80;
const QUERY_MAX = 2_000;
const RESOURCE = /^[a-z][a-z0-9-]{0,40}$/;

export interface SavedViewRow {
  id: string;
  adminUserId: string;
  resource: string;
  name: string;
  query: Record<string, unknown>;
  createdAt: Date;
}

export interface SavedViewStore {
  adminSavedView?: {
    findMany: (args: { where: { adminUserId: string; resource?: string }; orderBy: { createdAt: "desc" } }) => Promise<SavedViewRow[]>;
    create: (args: { data: { adminUserId: string; resource: string; name: string; query: Record<string, unknown> } }) => Promise<SavedViewRow>;
    findUnique: (args: { where: { id: string } }) => Promise<SavedViewRow | null>;
    delete: (args: { where: { id: string } }) => Promise<unknown>;
  };
}

export type SavedViewInput = { ok: true; resource: string; name: string; query: Record<string, unknown> } | { ok: false; error: "invalid" };

/** The cap is fixed. A query-string cap or pageSize cannot raise it. */
export function assertExportCap(count: number): void {
  if (!Number.isInteger(count) || count < 0 || count > EXPORT_ROW_CAP) {
    throw new BadRequestException({ ok: false, error: "export_too_large" });
  }
}

export function exportCsvAudit(actorEmail: string, resource: string, count: number): AuditInput {
  assertExportCap(count);
  return { actorEmail, action: "export.csv", meta: { resource, count } };
}

export function parseSavedView(input: { resource?: unknown; name?: unknown; query?: unknown }): SavedViewInput {
  const resource = typeof input.resource === "string" ? input.resource.trim() : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!RESOURCE.test(resource) || !name || name.length > NAME_MAX) return { ok: false, error: "invalid" };
  if (!input.query || typeof input.query !== "object" || Array.isArray(input.query)) return { ok: false, error: "invalid" };
  const query = input.query as Record<string, unknown>;
  if (JSON.stringify(query).length > QUERY_MAX) return { ok: false, error: "invalid" };
  return { ok: true, resource, name, query };
}

export async function listSavedViews(store: SavedViewStore, adminUserId: string, resource?: string): Promise<SavedViewRow[]> {
  const views = store.adminSavedView;
  if (!views) return [];
  const where = resource && RESOURCE.test(resource) ? { adminUserId, resource } : { adminUserId };
  return views.findMany({ where, orderBy: { createdAt: "desc" } });
}

export async function createSavedView(store: SavedViewStore, adminUserId: string, input: SavedViewInput & { ok: true }): Promise<SavedViewRow> {
  const views = store.adminSavedView;
  if (!views) throw new Error("saved views are unavailable");
  return views.create({ data: { adminUserId, resource: input.resource, name: input.name, query: input.query } });
}

export async function deleteSavedView(store: SavedViewStore, adminUserId: string, id: string): Promise<"deleted" | "missing"> {
  const views = store.adminSavedView;
  if (!views) return "missing";
  const row = await views.findUnique({ where: { id } });
  if (!row || row.adminUserId !== adminUserId) return "missing";
  await views.delete({ where: { id } });
  return "deleted";
}
