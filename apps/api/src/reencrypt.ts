import { CryptoService, V2_PREFIX, encryptionStartupError, v2Configured } from "./crypto.service";

export const REENCRYPT_BATCH = 100;

export interface ReencryptCounts {
  scanned: number;
  skipped: number;
  rewritten: number;
  failed: number;
}

export interface ReencryptReport extends ReencryptCounts {
  dryRun: boolean;
}

export interface ConnectionEncRow {
  id: string;
  accessTokenEnc: string;
  pinEnc: string | null;
  systemUserTokenEnc: string | null;
}

export interface WorkspaceEncRow {
  id: string;
  leadExportSecretEnc: string | null;
  crmWebhookSecretEnc?: string | null;
}

export interface ReencryptWrites {
  updateConnection(
    id: string,
    data: Partial<Pick<ConnectionEncRow, "accessTokenEnc" | "pinEnc" | "systemUserTokenEnc">>,
  ): Promise<void>;
  updateWorkspace(id: string, data: { leadExportSecretEnc?: string; crmWebhookSecretEnc?: string }): Promise<void>;
}

export interface ReencryptStore {
  listConnections(afterId: string | null, take: number): Promise<ConnectionEncRow[]>;
  listWorkspaces(afterId: string | null, take: number): Promise<WorkspaceEncRow[]>;
  transaction(fn: (tx: ReencryptWrites) => Promise<void>): Promise<void>;
}

interface PlannedConnection {
  id: string;
  data: Partial<Pick<ConnectionEncRow, "accessTokenEnc" | "pinEnc" | "systemUserTokenEnc">>;
  fields: number;
}

interface PlannedWorkspace {
  id: string;
  data: { leadExportSecretEnc?: string; crmWebhookSecretEnc?: string };
  fields: number;
}

export function parseReencryptArgs(argv: string[]): { dryRun: boolean } {
  let dryRun = false;
  for (const arg of argv) {
    if (arg === "--dry-run") dryRun = true;
    else throw new Error("Usage: pnpm --filter @sabbaq/api reencrypt [--dry-run]");
  }
  return { dryRun };
}

export function assertReencryptReady(env: NodeJS.ProcessEnv = process.env): void {
  const error = encryptionStartupError(env);
  if (error) throw new Error(error);
  if (!v2Configured(env)) throw new Error("Set ENCRYPTION_KEY_V2 and ENCRYPTION_SALT_V2 before re-encrypting");
}

/** Counts only. Ciphertext and plaintext never leave this function. */
export function formatReencryptReport(report: ReencryptReport): string {
  return JSON.stringify({
    dryRun: report.dryRun,
    scanned: report.scanned,
    skipped: report.skipped,
    rewritten: report.rewritten,
    failed: report.failed,
  });
}

export async function runReencrypt(
  store: ReencryptStore,
  options: { dryRun: boolean; batchSize?: number; crypto?: CryptoService } = { dryRun: false },
): Promise<ReencryptReport> {
  assertReencryptReady();
  const crypto = options.crypto ?? new CryptoService();
  const batchSize = options.batchSize ?? REENCRYPT_BATCH;
  const counts = emptyCounts();
  await rewriteConnections(store, crypto, options.dryRun, batchSize, counts);
  await rewriteWorkspaces(store, crypto, options.dryRun, batchSize, counts);
  return { dryRun: options.dryRun, ...counts };
}

async function rewriteConnections(
  store: ReencryptStore,
  crypto: CryptoService,
  dryRun: boolean,
  batchSize: number,
  counts: ReencryptCounts,
): Promise<void> {
  let afterId: string | null = null;
  for (;;) {
    const rows = await store.listConnections(afterId, batchSize);
    if (rows.length === 0) return;
    const planned: PlannedConnection[] = [];
    for (const row of rows) {
      const data: PlannedConnection["data"] = {};
      let fields = 0;
      const access = takeField(row.accessTokenEnc, crypto, counts);
      if (typeof access === "string") {
        data.accessTokenEnc = access;
        fields += 1;
      }
      const pin = takeField(row.pinEnc, crypto, counts);
      if (typeof pin === "string") {
        data.pinEnc = pin;
        fields += 1;
      }
      const system = takeField(row.systemUserTokenEnc, crypto, counts);
      if (typeof system === "string") {
        data.systemUserTokenEnc = system;
        fields += 1;
      }
      if (fields > 0) planned.push({ id: row.id, data, fields });
    }
    await commitConnections(store, planned, dryRun, counts);
    afterId = rows[rows.length - 1]?.id ?? afterId;
    if (rows.length < batchSize) return;
  }
}

async function rewriteWorkspaces(
  store: ReencryptStore,
  crypto: CryptoService,
  dryRun: boolean,
  batchSize: number,
  counts: ReencryptCounts,
): Promise<void> {
  let afterId: string | null = null;
  for (;;) {
    const rows = await store.listWorkspaces(afterId, batchSize);
    if (rows.length === 0) return;
    const planned: PlannedWorkspace[] = [];
    for (const row of rows) {
      const data: PlannedWorkspace["data"] = {};
      let fields = 0;
      const lead = takeField(row.leadExportSecretEnc, crypto, counts);
      if (typeof lead === "string") {
        data.leadExportSecretEnc = lead;
        fields += 1;
      }
      const crm = takeField(row.crmWebhookSecretEnc ?? null, crypto, counts);
      if (typeof crm === "string") {
        data.crmWebhookSecretEnc = crm;
        fields += 1;
      }
      if (fields > 0) planned.push({ id: row.id, data, fields });
    }
    await commitWorkspaces(store, planned, dryRun, counts);
    afterId = rows[rows.length - 1]?.id ?? afterId;
    if (rows.length < batchSize) return;
  }
}

async function commitConnections(
  store: ReencryptStore,
  planned: PlannedConnection[],
  dryRun: boolean,
  counts: ReencryptCounts,
): Promise<void> {
  const fields = planned.reduce((sum, row) => sum + row.fields, 0);
  if (fields === 0) return;
  if (dryRun) {
    counts.rewritten += fields;
    return;
  }
  try {
    await store.transaction(async (tx) => {
      for (const row of planned) await tx.updateConnection(row.id, row.data);
    });
    counts.rewritten += fields;
  } catch {
    counts.failed += fields;
  }
}

async function commitWorkspaces(
  store: ReencryptStore,
  planned: PlannedWorkspace[],
  dryRun: boolean,
  counts: ReencryptCounts,
): Promise<void> {
  if (planned.length === 0) return;
  if (dryRun) {
    counts.rewritten += planned.length;
    return;
  }
  try {
    await store.transaction(async (tx) => {
      for (const row of planned) await tx.updateWorkspace(row.id, row.data);
    });
    counts.rewritten += planned.length;
  } catch {
    counts.failed += planned.length;
  }
}

/** `null` means already counted as empty, skipped, or failed. A string is the next ciphertext. */
function takeField(value: string | null, crypto: CryptoService, counts: ReencryptCounts): string | null {
  if (!value) return null;
  counts.scanned += 1;
  if (value.startsWith(V2_PREFIX)) {
    counts.skipped += 1;
    return null;
  }
  try {
    const next = crypto.encrypt(crypto.decrypt(value));
    if (!next.startsWith(V2_PREFIX)) {
      counts.failed += 1;
      return null;
    }
    return next;
  } catch {
    counts.failed += 1;
    return null;
  }
}

function emptyCounts(): ReencryptCounts {
  return { scanned: 0, skipped: 0, rewritten: 0, failed: 0 };
}
