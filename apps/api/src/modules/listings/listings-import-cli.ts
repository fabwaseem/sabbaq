import { readFileSync } from "fs";
import { planListingImport, type WorkspaceArea } from "@sabbaq/core";
import { listingData } from "./listing-data";
import { LISTING_IMPORT_TX } from "./listing-tx";
import { createScopedPrisma } from "../common/prisma.service";
import { withSystemScope, withWorkspace } from "../workspace/workspace-scope";

export interface ImportArgs {
  workspace: string;
  file: string;
  apply: boolean;
  strategy: "replace" | "upsert";
}

export function parseImportArgs(argv: string[]): ImportArgs {
  let workspace = "";
  let file = "";
  let apply = false;
  let strategy: "replace" | "upsert" = "replace";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--apply") apply = true;
    else if (arg === "--workspace") workspace = argv[++i] ?? "";
    else if (arg === "--file") file = argv[++i] ?? "";
    else if (arg === "--strategy") {
      const value = argv[++i];
      strategy = value === "upsert" ? "upsert" : "replace";
    }
  }
  if (!workspace || !file) {
    throw new Error("Usage: listings:import --workspace <slug> --file <csv> [--apply] [--strategy upsert]");
  }
  return { workspace, file, apply, strategy };
}

async function main() {
  const args = parseImportArgs(process.argv.slice(2));
  const csv = readFileSync(args.file, "utf8");
  const prisma = createScopedPrisma();
  try {
    const workspace = await withSystemScope(async () => await prisma.workspace.findUnique({ where: { slug: args.workspace } }));
    if (!workspace) throw new Error(`No workspace with slug ${args.workspace}`);
    const areas = Array.isArray(workspace.areas) ? (workspace.areas as unknown as WorkspaceArea[]) : [];
    const existing = await withWorkspace(workspace.id, async () => await prisma.listing.findMany({ where: { workspaceId: workspace.id } }));
    const plan = planListingImport(csv, areas, existing.map((row) => ({ ref: row.ref, active: row.active })), args.strategy);
    const summary = {
      valid: plan.valid,
      errors: plan.errors,
      warnings: plan.warnings,
      missingPermits: plan.missingPermits,
      toCreate: plan.toCreate,
      toUpdate: plan.toUpdate,
      toDeactivate: plan.toDeactivate,
    };
    if (!args.apply) {
      console.log(JSON.stringify(summary, null, 2));
      if (!plan.valid) process.exitCode = 1;
      return;
    }
    if (!plan.valid) {
      console.log(JSON.stringify(summary, null, 2));
      process.exitCode = 1;
      return;
    }
    await withWorkspace(workspace.id, async () => await prisma.$transaction(async (tx) => {
        for (const ref of plan.toDeactivate) {
          await tx.listing.updateMany({ where: { workspaceId: workspace.id, ref }, data: { active: false } });
        }
        for (const row of plan.rows) {
          const current = await tx.listing.findFirst({ where: { workspaceId: workspace.id, ref: row.ref } });
          const data = listingData(row, workspace.id);
          if (current) await tx.listing.update({ where: { id: current.id }, data });
          else await tx.listing.create({ data });
        }
      }, LISTING_IMPORT_TX),
    );
    console.log(JSON.stringify({ ...summary, imported: plan.rows.length }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Import failed");
    process.exit(1);
  });
}
