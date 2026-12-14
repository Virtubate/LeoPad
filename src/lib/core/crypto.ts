import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

// Gitignored; a random key per checkout, so local data never shares a key with anything else.
const LOCAL_KEY_FILE = ".leopad-local-key";
export const MIN_KEY_LENGTH = 8;
let localKey: Buffer | null = null;
let derived: { secret: string; key: Buffer } | null = null;

function key(): Buffer | null {
  const secret = process.env.LEOPAD_ENCRYPTION_KEY?.trim() ?? "";
  if (secret.length >= MIN_KEY_LENGTH) {
    // scrypt makes a short passphrase expensive to brute-force; derived once per process.
    if (derived?.secret !== secret) derived = { secret, key: scryptSync(secret, "leopad-application-answers", 32) };
    return derived.key;
  }
  if (process.env.NODE_ENV !== "development") return null;
  if (!localKey) {
    if (!existsSync(LOCAL_KEY_FILE)) writeFileSync(LOCAL_KEY_FILE, randomBytes(32).toString("base64url"), { mode: 0o600 });
    localKey = createHash("sha256").update(readFileSync(LOCAL_KEY_FILE, "utf8").trim()).digest();
  }
  return localKey;
}

export function encryptionReady(): boolean {
  return key() !== null;
}

/** Why answers can't be saved, without revealing anything about the key itself. */
export function encryptionProblem(): string | null {
  if (key()) return null;
  return process.env.LEOPAD_ENCRYPTION_KEY?.trim()
    ? `The encryption key is too short. It needs at least ${MIN_KEY_LENGTH} characters.`
    : "The encryption key isn't set.";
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

function linkSignature(value: string): string | null {
  const k = key();
  if (!k) return null;
  const linkKey = createHash("sha256").update(k).update("leopad-answer-links").digest();
  return createHmac("sha256", linkKey).update(value).digest("base64url").slice(0, 32);
}

/** "<value>.<signature>", for links that act on the user's behalf without a sign-in. */
export function signValue(value: string): string {
  const sig = linkSignature(value);
  if (!sig) throw new Error("LEOPAD_ENCRYPTION_KEY is not set.");
  return `${value}.${sig}`;
}

/** The value inside a token from `signValue`, or null when the signature doesn't match. */
export function verifySigned(token: string): string | null {
  const at = token.lastIndexOf(".");
  if (at <= 0) return null;
  const value = token.slice(0, at);
  const expected = linkSignature(value);
  const given = Buffer.from(token.slice(at + 1));
  if (!expected || given.length !== expected.length) return null;
  return timingSafeEqual(given, Buffer.from(expected)) ? value : null;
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
