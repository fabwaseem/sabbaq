import { ForbiddenException } from "@nestjs/common";
import { randomBytes } from "crypto";
import { hash } from "bcryptjs";
import { afterEach, describe, expect, it } from "vitest";
import { CryptoService } from "../src/modules/crypto/crypto.service";
import { confirmTotp, currentTotp, saveTotpSecret, startTotp, totpGate, TOTP_GRACE_MS, acceptSecondFactor, type RecoveryCodeRow, type TotpStore, type TotpUser } from "../src/modules/admin/admin-totp";
import { AdminUsers } from "../src/modules/admin/admin-users";
import { isAdminKeyPath, isAdminTotpPath } from "../src/modules/desk/desk.guard";

const EMAIL = "owner@getsabbaq.com";
const PASSWORD = "correct-horse-battery-staple";
const envNames = ["ENCRYPTION_KEY_V2", "ENCRYPTION_SALT_V2"] as const;
const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));

afterEach(() => {
  for (const name of envNames) {
    const value = previous[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function memory(user: TotpUser) {
  const codes: RecoveryCodeRow[] = [];
  const store: TotpStore = {
    adminUser: {
      update: async ({ data }) => {
        if ("totpSecretEnc" in data) user.totpSecretEnc = data.totpSecretEnc ?? null;
        if ("totpConfirmedAt" in data) user.totpConfirmedAt = data.totpConfirmedAt ?? null;
      },
    },
    adminRecoveryCode: {
      deleteMany: async () => {
        codes.splice(0, codes.length);
      },
      createMany: async ({ data }) => {
        for (const row of data) codes.push({ id: `code_${codes.length + 1}`, adminUserId: row.adminUserId, codeHash: row.codeHash, usedAt: null });
      },
      findUnique: async ({ where }) => codes.find((row) => row.codeHash === where.codeHash) ?? null,
      update: async ({ where, data }) => {
        const row = codes.find((item) => item.id === where.id);
        if (row) row.usedAt = data.usedAt;
      },
    },
  };
  return { store, codes };
}

describe("admin totp", () => {
  it("refuses an owner whose grace ended eight days ago", async () => {
    const now = new Date("2026-10-10T12:00:00.000Z");
    const createdAt = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000);
    expect(totpGate({ role: "owner", totpConfirmedAt: null, createdAt }, now)).toBe("totp_required");
    expect(now.getTime() - createdAt.getTime()).toBeGreaterThan(TOTP_GRACE_MS);
    const passwordHash = await hash(PASSWORD, 4);
    const user = {
      id: "adm_owner",
      email: EMAIL,
      passwordHash,
      role: "owner",
      sessionVersion: 0,
      disabledAt: null,
      totpSecretEnc: null,
      totpConfirmedAt: null,
      createdAt,
    };
    const prisma = {
      adminUser: {
        findUnique: async () => user,
        update: async () => user,
      },
    };
    const users = new AdminUsers(prisma as never, new CryptoService());
    await expect(users.openSession(EMAIL, PASSWORD)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("keeps a wrong code from confirming and spends a recovery code once", async () => {
    process.env.ENCRYPTION_KEY_V2 = randomBytes(32).toString("base64");
    process.env.ENCRYPTION_SALT_V2 = randomBytes(32).toString("base64");
    const crypto = new CryptoService();
    const user: TotpUser = { id: "adm_owner", email: EMAIL, role: "owner", totpSecretEnc: null, totpConfirmedAt: null, createdAt: new Date() };
    const { store } = memory(user);
    const started = startTotp({ email: EMAIL });
    const encrypted = crypto.encrypt(started.secret);
    expect(encrypted.startsWith("v2:")).toBe(true);
    await saveTotpSecret(store, user.id, encrypted);
    expect(user.totpSecretEnc?.startsWith("v2:")).toBe(true);

    const live = currentTotp(started.secret);
    const wrong = await confirmTotp({
      store,
      user,
      code: live === "000000" ? "111111" : "000000",
      decrypt: (payload) => crypto.decrypt(payload),
    });
    expect(wrong).toEqual({ ok: false, error: "invalid" });
    expect(user.totpConfirmedAt).toBeNull();

    const confirmed = await confirmTotp({
      store,
      user,
      code: currentTotp(started.secret),
      decrypt: (payload) => crypto.decrypt(payload),
    });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(JSON.stringify(confirmed)).not.toContain(started.secret);
    const recovery = confirmed.recoveryCodes[0] ?? "";
    const signedIn = { ...user, totpConfirmedAt: new Date() };
    expect(await acceptSecondFactor({ store, user: signedIn, code: recovery, decrypt: (payload) => crypto.decrypt(payload) })).toBe(true);
    expect(await acceptSecondFactor({ store, user: signedIn, code: recovery, decrypt: (payload) => crypto.decrypt(payload) })).toBe(false);
  });

  it("exposes the totp routes to the admin key", () => {
    expect(isAdminTotpPath("/v1/admin/totp/setup")).toBe(true);
    expect(isAdminKeyPath("/v1/admin/totp/confirm")).toBe(true);
  });
});
