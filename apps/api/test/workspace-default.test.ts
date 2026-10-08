import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const tables = ["Agent", "Listing", "Conversation", "CostEvent", "WhatsAppConnection"];

describe("workspaceId deploy default", () => {
  it("sets a demo default in the workspace migration and the follow-up", () => {
    const root = join(__dirname, "../prisma/migrations");
    const original = readFileSync(join(root, "20261008120000_workspaces/migration.sql"), "utf8");
    const followUp = readFileSync(join(root, "20261008181000_workspace_id_default/migration.sql"), "utf8");
    const schema = readFileSync(join(__dirname, "../prisma/schema.prisma"), "utf8");
    for (const table of tables) {
      const statement = `ALTER TABLE "${table}" ALTER COLUMN "workspaceId" SET DEFAULT 'demo';`;
      expect(original).toContain(statement);
      expect(followUp).toContain(statement);
    }
    expect(schema.match(/workspaceId\s+String[^\n]*@default\("demo"\)/g)?.length).toBe(tables.length);
    expect(followUp).toContain("Drop these defaults in a later migration");
  });
});
