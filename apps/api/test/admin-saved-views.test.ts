import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { safeAuditMeta } from "../src/modules/common/audit";
import { missingAdminPerms } from "../src/modules/admin/admin-perm";
import { AdminSavedViewsController } from "../src/modules/admin/admin-saved-views.controller";
import {
  EXPORT_ROW_CAP,
  assertExportCap,
  createSavedView,
  deleteSavedView,
  exportCsvAudit,
  listSavedViews,
  parseSavedView,
  type SavedViewRow,
  type SavedViewStore,
} from "../src/modules/admin/saved-views";
import { isAdminKeyPath } from "../src/modules/desk/desk.guard";

function memory(seed: SavedViewRow[] = []) {
  const rows = [...seed];
  let seq = rows.length;
  const store: SavedViewStore = {
    adminSavedView: {
      findMany: async ({ where }) => rows.filter((row) => row.adminUserId === where.adminUserId && (!where.resource || row.resource === where.resource)),
      create: async ({ data }) => {
        const row: SavedViewRow = { id: `view_${++seq}`, createdAt: new Date(), ...data };
        rows.push(row);
        return row;
      },
      findUnique: async ({ where }) => rows.find((row) => row.id === where.id) ?? null,
      delete: async ({ where }) => {
        const index = rows.findIndex((row) => row.id === where.id);
        if (index >= 0) rows.splice(index, 1);
      },
    },
  };
  return { store, rows };
}

describe("saved views and csv cap", () => {
  it("hides one admin's view from another", async () => {
    const { store } = memory();
    const parsed = parseSavedView({ resource: "workspaces", name: "Marina", query: { q: "marina" } });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    await createSavedView(store, "adm_owner", parsed);
    expect(await listSavedViews(store, "adm_support")).toEqual([]);
    expect(await listSavedViews(store, "adm_owner")).toHaveLength(1);
    const hidden = await listSavedViews(store, "adm_owner");
    expect(await deleteSavedView(store, "adm_support", hidden[0]?.id ?? "")).toBe("missing");
    expect(await listSavedViews(store, "adm_owner")).toHaveLength(1);
  });

  it("refuses 5001 rows and audits a smaller export with the resource and the count", () => {
    expect(() => assertExportCap(EXPORT_ROW_CAP + 1)).toThrow(BadRequestException);
    try {
      assertExportCap(5001);
    } catch (error) {
      expect(error).toMatchObject({ response: { error: "export_too_large" } });
    }
    expect(() => assertExportCap(EXPORT_ROW_CAP)).not.toThrow();
    const audit = exportCsvAudit("owner@getsabbaq.com", "billing", 12);
    expect(audit.action).toBe("export.csv");
    expect(safeAuditMeta(audit.meta)).toEqual({ resource: "billing", count: 12 });
    expect(JSON.stringify(audit.meta)).not.toContain("rows");
  });

  it("exposes saved views to the admin key and requires a permission decorator", () => {
    expect(isAdminKeyPath("/v1/admin/saved-views")).toBe(true);
    expect(isAdminKeyPath("/v1/admin/saved-views/view_1")).toBe(true);
    expect(missingAdminPerms([AdminSavedViewsController])).toEqual([]);
  });
});
