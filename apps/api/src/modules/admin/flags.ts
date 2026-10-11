import type { AuditInput } from "../common/audit";

export const KILL_KEYS = ["kill.sends", "kill.llm", "kill.checkout"] as const;
export type KillKey = (typeof KILL_KEYS)[number];

export interface FlagRow {
  id: string;
  key: string;
  enabled: boolean;
  scope: string;
  workspaceId: string | null;
  updatedBy: string;
  updatedAt: Date;
}

export interface FlagStore {
  featureFlag?: {
    findMany: (args: { where: { key?: string } }) => Promise<FlagRow[]>;
    create: (args: { data: { key: string; enabled: boolean; scope: string; workspaceId: string | null; updatedBy: string } }) => Promise<FlagRow>;
    update: (args: { where: { id: string }; data: { enabled: boolean; updatedBy: string } }) => Promise<FlagRow>;
  };
}

export function isKillKey(value: string): value is KillKey {
  return (KILL_KEYS as readonly string[]).includes(value);
}

/** Workspace row wins. A missing key is off. Each call reads the store again. */
export async function flagEnabled(store: FlagStore, key: string, workspaceId?: string | null): Promise<boolean> {
  const rows = store.featureFlag ? await store.featureFlag.findMany({ where: { key } }) : [];
  if (workspaceId) {
    const scoped = rows.find((row) => row.scope === "workspace" && row.workspaceId === workspaceId);
    if (scoped) return scoped.enabled;
  }
  return rows.find((row) => row.scope === "global" && !row.workspaceId)?.enabled ?? false;
}

export async function setFlag(
  store: FlagStore,
  input: { key: string; enabled: boolean; scope?: string; workspaceId?: string | null; updatedBy: string },
): Promise<FlagRow> {
  const flags = store.featureFlag;
  if (!flags) throw new Error("flags are unavailable");
  const scope = input.scope === "workspace" ? "workspace" : "global";
  const workspaceId = scope === "workspace" ? input.workspaceId ?? null : null;
  const rows = await flags.findMany({ where: { key: input.key } });
  const existing = rows.find((row) => row.scope === scope && (row.workspaceId ?? null) === workspaceId);
  if (existing) return flags.update({ where: { id: existing.id }, data: { enabled: input.enabled, updatedBy: input.updatedBy } });
  return flags.create({ data: { key: input.key, enabled: input.enabled, scope, workspaceId, updatedBy: input.updatedBy } });
}

export async function killOn(store: FlagStore, key: KillKey): Promise<boolean> {
  return flagEnabled(store, key);
}

export function flagSetAudit(actorEmail: string, key: string, enabled: boolean): AuditInput {
  return { actorEmail, action: "flag.set", meta: { key, enabled } };
}

/** Env off stays off. A flag cannot open checkout, and kill.checkout closes it. */
export function checkoutOpen(envEnabled: boolean, killed: boolean): boolean {
  return envEnabled && !killed;
}

export async function sendUnlessKilled(input: {
  killed: boolean;
  send: () => Promise<string>;
}): Promise<{ status: "sent" | "not_sent"; waMessageId: string | null; reason?: string }> {
  if (input.killed) return { status: "not_sent", waMessageId: null, reason: "sends_paused" };
  const waMessageId = await input.send();
  return { status: "sent", waMessageId };
}
