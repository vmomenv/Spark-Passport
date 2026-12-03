import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";
const IV_BYTES = 12;

export function parseEncryptionKey(encoded: string): Buffer {
  const key = Buffer.from(encoded, "hex");

  if (key.length !== 32) {
    throw new Error("CLIENT_SECRET_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters.");
  }

  return key;
}

/**
 * Encrypts a client secret for storage. The database never holds plaintext
 * secrets; oidc-provider receives the decrypted value in memory only.
 */
export function encryptClientSecret(secret: string, encodedKey: string): string {
  const key = parseEncryptionKey(encodedKey);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptClientSecret(payload: string, encodedKey: string): string {
  const key = parseEncryptionKey(encodedKey);
  const [version, iv, tag, ciphertext] = payload.split(".");

  if (version !== VERSION || !iv || !tag || !ciphertext) {
    throw new Error("Unsupported encrypted client secret format.");
  }

  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
