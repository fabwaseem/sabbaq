import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { loadConfig } from "../common/config";

/**
 * AES-256-GCM for WhatsApp tokens, registration PINs, system-user tokens,
 * and the lead-export secret.
 *
 * Legacy ciphertext has no prefix. Its key is scrypt(DATA_ENCRYPTION_KEY,
 * "banowi-static-salt"). That salt stays so rows written before v2 still open.
 * Do not change it.
 *
 * v2 ciphertext is prefixed `v2:`. The AES key is HKDF-SHA256 over
 * ENCRYPTION_KEY_V2 (32 raw bytes, base64) with ENCRYPTION_SALT_V2 (at least
 * 16 raw bytes, base64) and info `sabbaq-encryption-v2`. A later version uses
 * a new prefix, a new pair of env vars, and a new info string, and keeps the
 * previous key until every `*Enc` value has been rewritten.
 */
export const LEGACY_SALT = "banowi-static-salt";
export const V2_PREFIX = "v2:";
export const V2_HKDF_INFO = "sabbaq-encryption-v2";
export const LEGACY_ENCRYPTION_WARNING =
  "ENCRYPTION_KEY_V2 is unset. New ciphertext uses the legacy format. Set ENCRYPTION_KEY_V2 (base64 of 32 bytes) and ENCRYPTION_SALT_V2 (base64 of at least 16 bytes).";

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function encryptionStartupError(env: NodeJS.ProcessEnv = process.env): string | null {
  const keyRaw = (env.ENCRYPTION_KEY_V2 ?? "").trim();
  const saltRaw = (env.ENCRYPTION_SALT_V2 ?? "").trim();
  if (!keyRaw && !saltRaw) return null;
  if (!keyRaw || !saltRaw) return "Set both ENCRYPTION_KEY_V2 and ENCRYPTION_SALT_V2, or leave both unset";
  const key = decodeBase64(keyRaw);
  if (!key || key.length !== 32) return "ENCRYPTION_KEY_V2 must be base64 for exactly 32 bytes";
  const salt = decodeBase64(saltRaw);
  if (!salt || salt.length < 16) return "ENCRYPTION_SALT_V2 must be base64 for at least 16 bytes";
  return null;
}

export function v2Configured(env: NodeJS.ProcessEnv = process.env): boolean {
  return encryptionStartupError(env) === null && Boolean((env.ENCRYPTION_KEY_V2 ?? "").trim());
}

export function deriveV2Key(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const error = encryptionStartupError(env);
  if (error) throw new Error(error);
  const keyRaw = (env.ENCRYPTION_KEY_V2 ?? "").trim();
  const saltRaw = (env.ENCRYPTION_SALT_V2 ?? "").trim();
  if (!keyRaw || !saltRaw) return null;
  const key = decodeBase64(keyRaw);
  const salt = decodeBase64(saltRaw);
  if (!key || !salt) return null;
  return Buffer.from(hkdfSync("sha256", key, salt, Buffer.from(V2_HKDF_INFO), 32));
}

@Injectable()
export class CryptoService implements OnModuleInit {
  private readonly log = new Logger(CryptoService.name);
  private legacyKey: Buffer | null = null;
  private v2Key: Buffer | null | undefined;

  onModuleInit(): void {
    const error = encryptionStartupError();
    if (error) throw new Error(error);
    if (!v2Configured()) this.log.warn(LEGACY_ENCRYPTION_WARNING);
  }

  encrypt(plaintext: string): string {
    const v2 = this.encryptionKeyV2();
    if (v2) return V2_PREFIX + seal(v2, plaintext);
    return seal(this.encryptionKey(), plaintext);
  }

  decrypt(payload: string): string {
    if (payload.startsWith(V2_PREFIX)) {
      const v2 = this.encryptionKeyV2();
      if (!v2) throw new Error("Cannot decrypt v2 ciphertext because ENCRYPTION_KEY_V2 is not configured");
      return open(v2, payload.slice(V2_PREFIX.length), 16);
    }
    return open(this.encryptionKey(), payload);
  }

  hmacSha256Hex(secret: string, payload: Buffer | string): string {
    return createHmac("sha256", secret).update(payload).digest("hex");
  }

  safeEqual(a: string, b: string): boolean {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && timingSafeEqual(left, right);
  }

  private encryptionKeyV2(): Buffer | null {
    if (this.v2Key !== undefined) return this.v2Key;
    this.v2Key = deriveV2Key();
    return this.v2Key;
  }

  private encryptionKey(): Buffer {
    if (this.legacyKey) return this.legacyKey;
    const secret = loadConfig().dataEncryptionKey;
    if (!secret) throw new Error("Set DATA_ENCRYPTION_KEY before storing a WhatsApp token");
    this.legacyKey = scryptSync(secret, LEGACY_SALT, 32);
    return this.legacyKey;
  }
}

function seal(key: Buffer, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64")).join(".");
}

function open(key: Buffer, payload: string, authTagLength?: number): string {
  const parts = payload.split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new Error("Ciphertext could not be decrypted");
  }
  try {
    const [iv, tag, data] = parts.map((part) => Buffer.from(part, "base64"));
    if (authTagLength !== undefined && tag.length !== authTagLength) {
      throw new Error("Ciphertext could not be decrypted");
    }
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      iv,
      authTagLength === undefined ? undefined : { authTagLength },
    );
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch (error) {
    if (error instanceof Error && error.message === "Ciphertext could not be decrypted") throw error;
    throw new Error("Ciphertext could not be decrypted");
  }
}

function decodeBase64(value: string): Buffer | null {
  if (!BASE64.test(value)) return null;
  const buf = Buffer.from(value, "base64");
  if (buf.length === 0) return null;
  if (buf.toString("base64").replace(/=+$/, "") !== value.replace(/=+$/, "")) return null;
  return buf;
}
