import { randomBytes } from "crypto";
import { afterEach, describe, expect, it } from "vitest";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import {
  formatReencryptReport,
  parseReencryptArgs,
  runReencrypt,
  type ConnectionEncRow,
  type ReencryptStore,
  type ReencryptWrites,
  type WorkspaceEncRow,
} from "../src/modules/crypto/reencrypt";

const names = ["DATA_ENCRYPTION_KEY", "ENCRYPTION_KEY_V2", "ENCRYPTION_SALT_V2"] as const;
const previous = new Map<string, string | undefined>(names.map((name) => [name, process.env[name]]));

afterEach(() => {
  for (const name of names) {
    const value = previous.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("reencrypt", () => {
  it("rewrites mixed rows once and skips values that are already v2", async () => {
    process.env.DATA_ENCRYPTION_KEY = "legacy-passphrase";
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    const legacy = new CryptoService();
    const store = new MemoryEncStore();
    store.connections.push({
      id: "c-legacy",
      accessTokenEnc: legacy.encrypt("access-token"),
      pinEnc: legacy.encrypt("pin"),
      systemUserTokenEnc: null,
    });
    setV2();
    const current = new CryptoService();
    store.connections.push({
      id: "c-v2",
      accessTokenEnc: current.encrypt("already-v2"),
      pinEnc: null,
      systemUserTokenEnc: current.encrypt("system-user"),
    });
    store.workspaces.push({ id: "w-legacy", leadExportSecretEnc: legacy.encrypt("export-secret") });
    store.workspaces.push({ id: "w-empty", leadExportSecretEnc: null });

    const first = await runReencrypt(store, { dryRun: false, crypto: current });
    expect(first).toMatchObject({ dryRun: false, scanned: 5, skipped: 2, rewritten: 3, failed: 0 });
    expect(store.transactions).toBe(2);
    expect(store.connections[0]?.accessTokenEnc.startsWith("v2:")).toBe(true);
    expect(store.connections[0]?.pinEnc?.startsWith("v2:")).toBe(true);
    expect(store.connections[1]?.accessTokenEnc.startsWith("v2:")).toBe(true);
    expect(current.decrypt(store.connections[0]!.accessTokenEnc)).toBe("access-token");
    expect(current.decrypt(store.connections[0]!.pinEnc!)).toBe("pin");
    expect(current.decrypt(store.workspaces[0]!.leadExportSecretEnc!)).toBe("export-secret");
    expect(formatReencryptReport(first)).not.toContain("access-token");
    expect(formatReencryptReport(first)).not.toContain("export-secret");
    expect(formatReencryptReport(first)).not.toContain(store.connections[0]!.accessTokenEnc);

    const transactions = store.transactions;
    const second = await runReencrypt(store, { dryRun: false, crypto: new CryptoService() });
    expect(second).toMatchObject({ scanned: 5, skipped: 5, rewritten: 0, failed: 0 });
    expect(store.transactions).toBe(transactions);
  });

  it("dry-run counts rows and does not write", async () => {
    process.env.DATA_ENCRYPTION_KEY = "legacy-passphrase";
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    const legacy = new CryptoService();
    const stored = legacy.encrypt("access-token");
    setV2();
    const store = new MemoryEncStore();
    store.connections.push({ id: "c1", accessTokenEnc: stored, pinEnc: null, systemUserTokenEnc: null });
    const report = await runReencrypt(store, { dryRun: true });
    expect(report).toMatchObject({ dryRun: true, scanned: 1, skipped: 0, rewritten: 1, failed: 0 });
    expect(store.connections[0]?.accessTokenEnc).toBe(stored);
    expect(store.transactions).toBe(0);
    expect(formatReencryptReport(report)).toBe('{"dryRun":true,"scanned":1,"skipped":0,"rewritten":1,"failed":0}');
  });

  it("counts a wrong legacy key as failed and leaves the row in place", async () => {
    process.env.DATA_ENCRYPTION_KEY = "one";
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    const stored = new CryptoService().encrypt("access-token");
    process.env.DATA_ENCRYPTION_KEY = "two";
    setV2();
    const store = new MemoryEncStore();
    store.connections.push({ id: "c1", accessTokenEnc: stored, pinEnc: null, systemUserTokenEnc: null });
    const report = await runReencrypt(store, { dryRun: false });
    expect(report.failed).toBe(1);
    expect(report.rewritten).toBe(0);
    expect(store.connections[0]?.accessTokenEnc).toBe(stored);
    expect(store.transactions).toBe(0);
    const printed = formatReencryptReport(report);
    expect(printed).not.toContain("access-token");
    expect(printed).not.toContain(stored);
    expect(printed).not.toContain("two");
  });

  it("writes each batch inside its own transaction", async () => {
    process.env.DATA_ENCRYPTION_KEY = "legacy-passphrase";
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    const legacy = new CryptoService();
    const store = new MemoryEncStore();
    for (const id of ["a", "b", "c"]) {
      store.connections.push({
        id,
        accessTokenEnc: legacy.encrypt(`token-${id}`),
        pinEnc: null,
        systemUserTokenEnc: null,
      });
    }
    setV2();
    const report = await runReencrypt(store, { dryRun: false, batchSize: 2 });
    expect(report.rewritten).toBe(3);
    expect(store.transactions).toBe(2);
    expect(store.batchSizes).toEqual([2, 1]);
  });

  it("rejects unknown arguments without echoing them", () => {
    expect(parseReencryptArgs(["--dry-run"])).toEqual({ dryRun: true });
    expect(parseReencryptArgs([])).toEqual({ dryRun: false });
    expect(() => parseReencryptArgs(["--apply"])).toThrow("Usage: pnpm --filter @sabbaq/api reencrypt [--dry-run]");
  });
});

function setV2() {
  process.env.ENCRYPTION_KEY_V2 = randomBytes(32).toString("base64");
  process.env.ENCRYPTION_SALT_V2 = randomBytes(32).toString("base64");
}

class MemoryEncStore implements ReencryptStore {
  connections: ConnectionEncRow[] = [];
  workspaces: WorkspaceEncRow[] = [];
  transactions = 0;
  batchSizes: number[] = [];

  async listConnections(afterId: string | null, take: number): Promise<ConnectionEncRow[]> {
    return this.page(this.connections, afterId, take);
  }

  async listWorkspaces(afterId: string | null, take: number): Promise<WorkspaceEncRow[]> {
    return this.page(this.workspaces, afterId, take);
  }

  async transaction(fn: (tx: ReencryptWrites) => Promise<void>): Promise<void> {
    const pending: Array<() => void> = [];
    const sizes = { n: 0 };
    const tx: ReencryptWrites = {
      updateConnection: async (id, data) => {
        sizes.n += 1;
        pending.push(() => {
          const row = this.connections.find((item) => item.id === id);
          if (!row) return;
          Object.assign(row, data);
        });
      },
      updateWorkspace: async (id, data) => {
        sizes.n += 1;
        pending.push(() => {
          const row = this.workspaces.find((item) => item.id === id);
          if (!row) return;
          if (typeof data.leadExportSecretEnc === "string") row.leadExportSecretEnc = data.leadExportSecretEnc;
          if (typeof data.crmWebhookSecretEnc === "string") row.crmWebhookSecretEnc = data.crmWebhookSecretEnc;
        });
      },
    };
    await fn(tx);
    for (const apply of pending) apply();
    this.transactions += 1;
    this.batchSizes.push(sizes.n);
  }

  private page<T extends { id: string }>(rows: T[], afterId: string | null, take: number): T[] {
    return rows
      .filter((row) => (afterId ? row.id > afterId : true))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, take);
  }
}
