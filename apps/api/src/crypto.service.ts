import { Injectable } from "@nestjs/common";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { loadConfig } from "./config";

/**
 * AES-256-GCM for WhatsApp tokens and the registration PIN.
 *
 * Ported from Banowi. The key is derived with the same scrypt salt so a token
 * written by that service can be read here. The key is loaded on first use so
 * the simulator still boots when `DATA_ENCRYPTION_KEY` is unset.
 */
@Injectable()
export class CryptoService {
  private key: Buffer | null = null;

  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64")).join(".");
  }

  decrypt(payload: string): string {
    const [iv, tag, data] = payload.split(".").map((part) => Buffer.from(part, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", this.encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  }

  hmacSha256Hex(secret: string, payload: Buffer | string): string {
    return createHmac("sha256", secret).update(payload).digest("hex");
  }

  safeEqual(a: string, b: string): boolean {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && timingSafeEqual(left, right);
  }

  private encryptionKey(): Buffer {
    if (this.key) return this.key;
    const secret = loadConfig().dataEncryptionKey;
    if (!secret) {
      throw new Error("Set DATA_ENCRYPTION_KEY before storing a WhatsApp token");
    }
    this.key = scryptSync(secret, "banowi-static-salt", 32);
    return this.key;
  }
}
