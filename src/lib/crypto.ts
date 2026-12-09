import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const DEV_KEY = "leopad-local-development-key-not-for-production";

function key(): Buffer | null {
  const secret = process.env.LEOPAD_ENCRYPTION_KEY?.trim() ?? "";
  if (secret.length >= 32) return createHash("sha256").update(secret).digest();
  return process.env.NODE_ENV === "production" ? null : createHash("sha256").update(DEV_KEY).digest();
}

export function encryptionReady(): boolean {
  return key() !== null;
}

/** AES-256-GCM; the result is "v1.<iv>.<tag>.<ciphertext>" in base64url. */
export function encrypt(plaintext: string): string {
  const k = key();
  if (!k) throw new Error("LEOPAD_ENCRYPTION_KEY is not set.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), body].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decrypt(sealed: string): string {
  const k = key();
  if (!k) throw new Error("LEOPAD_ENCRYPTION_KEY is not set.");
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || body === undefined) throw new Error("Unreadable encrypted value.");
  const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}
