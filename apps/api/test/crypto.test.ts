import { randomBytes } from "crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  CryptoService,
  LEGACY_ENCRYPTION_WARNING,
  V2_PREFIX,
  encryptionStartupError,
  v2Configured,
} from "../src/modules/crypto/crypto.service";

const names = ["DATA_ENCRYPTION_KEY", "ENCRYPTION_KEY_V2", "ENCRYPTION_SALT_V2"] as const;
const previous = new Map<string, string | undefined>(names.map((name) => [name, process.env[name]]));

afterEach(() => {
  for (const name of names) {
    const value = previous.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("encryption v2", () => {
  it("decrypts legacy ciphertext that has no prefix", () => {
    process.env.DATA_ENCRYPTION_KEY = "legacy-passphrase";
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    const crypto = new CryptoService();
    const stored = crypto.encrypt("whatsapp-token");
    expect(stored.startsWith(V2_PREFIX)).toBe(false);
    expect(new CryptoService().decrypt(stored)).toBe("whatsapp-token");
  });

  it("round-trips v2 and still opens a legacy row", () => {
    process.env.DATA_ENCRYPTION_KEY = "legacy-passphrase";
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    const legacy = new CryptoService().encrypt("pin-code");
    setV2();
    const crypto = new CryptoService();
    const stored = crypto.encrypt("system-user-token");
    expect(stored.startsWith(V2_PREFIX)).toBe(true);
    expect(crypto.decrypt(stored)).toBe("system-user-token");
    expect(crypto.decrypt(legacy)).toBe("pin-code");
  });

  it("rejects a v2 authentication tag that is not 16 bytes", () => {
    setV2();
    const stored = new CryptoService().encrypt("tag-length");
    const body = stored.slice(V2_PREFIX.length);
    const [iv, tag, data] = body.split(".");
    const short = Buffer.from(tag, "base64").subarray(0, 8).toString("base64");
    const truncated = `${V2_PREFIX}${iv}.${short}.${data}`;
    expect(() => new CryptoService().decrypt(truncated)).toThrow("Ciphertext could not be decrypted");
  });

  it("fails a wrong key without echoing the value or the ciphertext", () => {
    setV2();
    const stored = new CryptoService().encrypt("lead-export-secret");
    process.env.ENCRYPTION_KEY_V2 = randomBytes(32).toString("base64");
    let message = "";
    try {
      new CryptoService().decrypt(stored);
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toBe("Ciphertext could not be decrypted");
    expect(message).not.toContain("lead-export-secret");
    expect(message).not.toContain(stored);
    expect(message).not.toContain(process.env.ENCRYPTION_KEY_V2 ?? "");
  });

  it("fails fast on a malformed v2 key and does not print it", () => {
    const bad = "not-a-real-key-value";
    process.env.ENCRYPTION_KEY_V2 = bad;
    process.env.ENCRYPTION_SALT_V2 = randomBytes(16).toString("base64");
    const message = encryptionStartupError() ?? "";
    expect(message).toBe("ENCRYPTION_KEY_V2 must be base64 for exactly 32 bytes");
    expect(message).not.toContain(bad);
    expect(() => new CryptoService().onModuleInit()).toThrow(message);
    expect(v2Configured()).toBe(false);
  });

  it("fails fast when the salt is too short or only one variable is set", () => {
    process.env.ENCRYPTION_KEY_V2 = randomBytes(32).toString("base64");
    process.env.ENCRYPTION_SALT_V2 = randomBytes(8).toString("base64");
    expect(encryptionStartupError()).toBe("ENCRYPTION_SALT_V2 must be base64 for at least 16 bytes");
    delete process.env.ENCRYPTION_SALT_V2;
    expect(encryptionStartupError()).toBe("Set both ENCRYPTION_KEY_V2 and ENCRYPTION_SALT_V2, or leave both unset");
    delete process.env.ENCRYPTION_KEY_V2;
    process.env.ENCRYPTION_SALT_V2 = randomBytes(16).toString("base64");
    expect(encryptionStartupError()).toBe("Set both ENCRYPTION_KEY_V2 and ENCRYPTION_SALT_V2, or leave both unset");
  });

  it("warns at startup when v2 is unset and stays quiet when it is set", () => {
    delete process.env.ENCRYPTION_KEY_V2;
    delete process.env.ENCRYPTION_SALT_V2;
    const legacy = new CryptoService();
    const legacyNotes = notesOf(legacy);
    legacy.onModuleInit();
    expect(legacyNotes).toContain(`warn:${LEGACY_ENCRYPTION_WARNING}`);

    setV2();
    const ready = new CryptoService();
    const v2Notes = notesOf(ready);
    expect(() => ready.onModuleInit()).not.toThrow();
    expect(v2Notes).toEqual([]);
  });
});

function setV2() {
  process.env.ENCRYPTION_KEY_V2 = randomBytes(32).toString("base64");
  process.env.ENCRYPTION_SALT_V2 = randomBytes(32).toString("base64");
}

function notesOf(service: CryptoService): string[] {
  const notes: string[] = [];
  const log = (service as unknown as { log: { warn: (message: unknown) => void } }).log;
  log.warn = (message) => notes.push(`warn:${String(message)}`);
  return notes;
}
