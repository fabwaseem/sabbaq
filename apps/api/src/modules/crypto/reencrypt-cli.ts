import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { createScopedPrisma } from "../common/prisma.service";
import { formatReencryptReport, parseReencryptArgs, REENCRYPT_BATCH, runReencrypt, type ReencryptStore, type ReencryptWrites } from "./reencrypt";
import { withSystemScope } from "../workspace/workspace-scope";

function loadEnvFile() {
  for (const file of [resolve(process.cwd(), ".env"), resolve(process.cwd(), "../../.env")]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

function prismaStore(prisma: ReturnType<typeof createScopedPrisma>): ReencryptStore {
  return {
    async listConnections(afterId, take) {
      const rows = await prisma.whatsAppConnection.findMany({
        where: afterId ? { id: { gt: afterId } } : {},
        orderBy: { id: "asc" },
        take,
        select: { id: true, accessTokenEnc: true, pinEnc: true, systemUserTokenEnc: true },
      });
      return rows;
    },
    async listWorkspaces(afterId, take) {
      const rows = await prisma.workspace.findMany({
        where: afterId ? { id: { gt: afterId } } : {},
        orderBy: { id: "asc" },
        take,
        select: { id: true, leadExportSecretEnc: true, crmWebhookSecretEnc: true },
      });
      return rows;
    },
    async transaction(fn) {
      await prisma.$transaction(async (tx) => {
        const writes: ReencryptWrites = {
          async updateConnection(id, data) {
            await tx.whatsAppConnection.update({ where: { id }, data });
          },
          async updateWorkspace(id, data) {
            await tx.workspace.update({ where: { id }, data });
          },
        };
        await fn(writes);
      });
    },
  };
}

async function main() {
  const args = parseReencryptArgs(process.argv.slice(2));
  loadEnvFile();
  const prisma = createScopedPrisma();
  try {
    const report = await withSystemScope(async () => await runReencrypt(prismaStore(prisma), { dryRun: args.dryRun, batchSize: REENCRYPT_BATCH }));
    console.log(formatReencryptReport(report));
    if (report.failed > 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Re-encrypt failed";
    console.error(message);
    process.exit(1);
  });
}
