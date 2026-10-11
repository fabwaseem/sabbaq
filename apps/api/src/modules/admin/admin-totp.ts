import { createHash, randomBytes } from "crypto";
import { Secret, TOTP } from "otpauth";

export const TOTP_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
export const TOTP_ISSUER = "Sabbaq";
const RECOVERY_COUNT = 8;

export interface TotpUser {
  id: string;
  email: string;
  role: string;
  totpSecretEnc?: string | null;
  totpConfirmedAt?: Date | null;
  createdAt?: Date;
}

export interface RecoveryCodeRow {
  id: string;
  adminUserId: string;
  codeHash: string;
  usedAt: Date | null;
}

export interface TotpStore {
  adminUser?: {
    update: (args: { where: { id: string }; data: { totpSecretEnc?: string | null; totpConfirmedAt?: Date | null } }) => Promise<unknown>;
  };
  adminRecoveryCode?: {
    deleteMany: (args: { where: { adminUserId: string } }) => Promise<unknown>;
    createMany: (args: { data: { adminUserId: string; codeHash: string }[] }) => Promise<unknown>;
    findUnique: (args: { where: { codeHash: string } }) => Promise<RecoveryCodeRow | null>;
    update: (args: { where: { id: string }; data: { usedAt: Date } }) => Promise<unknown>;
  };
}

export type TotpGate = "session" | "code" | "totp_required";

/** Owners have seven days from creation. Every other role needs a confirmed authenticator first. */
export function totpGate(user: Pick<TotpUser, "role" | "totpConfirmedAt" | "createdAt">, now = new Date()): TotpGate {
  if (user.totpConfirmedAt) return "code";
  const created = user.createdAt?.getTime();
  if (user.role === "owner" && created != null && now.getTime() - created < TOTP_GRACE_MS) return "session";
  return "totp_required";
}

export function totpMatches(secret: string, code: string, now = Date.now()): boolean {
  const token = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(token)) return false;
  const delta = TOTP.validate({
    token,
    secret: Secret.fromBase32(secret),
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    timestamp: now,
    window: 1,
  });
  return delta !== null;
}

export function currentTotp(secret: string, now = Date.now()): string {
  return TOTP.generate({ secret: Secret.fromBase32(secret), algorithm: "SHA1", digits: 6, period: 30, timestamp: now });
}

export function hashRecoveryCode(code: string): string {
  return createHash("sha256").update(normalizeRecovery(code)).digest("hex");
}

export function newRecoveryCodes(): { plain: string[]; hashes: string[] } {
  const plain = Array.from({ length: RECOVERY_COUNT }, () => randomBytes(5).toString("hex"));
  return { plain, hashes: plain.map((code) => hashRecoveryCode(code)) };
}

export function startTotp(input: { email: string }): { secret: string; otpauthUrl: string } {
  const secret = new Secret({ size: 20 }).base32;
  const otpauthUrl = new TOTP({
    issuer: TOTP_ISSUER,
    label: input.email,
    secret,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
  }).toString();
  return { secret, otpauthUrl };
}

export async function saveTotpSecret(store: TotpStore, userId: string, encrypted: string): Promise<void> {
  if (!store.adminUser) throw new Error("admin users are unavailable");
  await store.adminUser.update({ where: { id: userId }, data: { totpSecretEnc: encrypted, totpConfirmedAt: null } });
}

export async function confirmTotp(input: {
  store: TotpStore;
  user: TotpUser;
  code: string;
  decrypt: (payload: string) => string;
  now?: Date;
}): Promise<{ ok: true; recoveryCodes: string[] } | { ok: false; error: "invalid" | "missing" | "confirmed" }> {
  if (input.user.totpConfirmedAt) return { ok: false, error: "confirmed" };
  const encrypted = input.user.totpSecretEnc;
  if (!encrypted) return { ok: false, error: "missing" };
  let secret = "";
  try {
    secret = input.decrypt(encrypted);
  } catch {
    return { ok: false, error: "invalid" };
  }
  if (!totpMatches(secret, input.code, (input.now ?? new Date()).getTime())) return { ok: false, error: "invalid" };
  const codes = newRecoveryCodes();
  if (!input.store.adminUser || !input.store.adminRecoveryCode) throw new Error("admin users are unavailable");
  await input.store.adminRecoveryCode.deleteMany({ where: { adminUserId: input.user.id } });
  await input.store.adminRecoveryCode.createMany({
    data: codes.hashes.map((codeHash) => ({ adminUserId: input.user.id, codeHash })),
  });
  await input.store.adminUser.update({ where: { id: input.user.id }, data: { totpConfirmedAt: input.now ?? new Date() } });
  return { ok: true, recoveryCodes: codes.plain };
}

export async function acceptSecondFactor(input: {
  store: TotpStore;
  user: TotpUser;
  code: string | undefined;
  decrypt: (payload: string) => string;
  now?: Date;
}): Promise<boolean> {
  const code = input.code?.trim() ?? "";
  if (!code) return false;
  const encrypted = input.user.totpSecretEnc;
  if (encrypted) {
    try {
      if (totpMatches(input.decrypt(encrypted), code, (input.now ?? new Date()).getTime())) return true;
    } catch {
      return false;
    }
  }
  return consumeRecoveryCode(input.store, input.user.id, code, input.now ?? new Date());
}

export async function consumeRecoveryCode(store: TotpStore, adminUserId: string, code: string, now = new Date()): Promise<boolean> {
  const codes = store.adminRecoveryCode;
  if (!codes) return false;
  const row = await codes.findUnique({ where: { codeHash: hashRecoveryCode(code) } });
  if (!row || row.adminUserId !== adminUserId || row.usedAt) return false;
  await codes.update({ where: { id: row.id }, data: { usedAt: now } });
  return true;
}

function normalizeRecovery(code: string): string {
  return code.trim().toLowerCase().replace(/[\s-]/g, "");
}
