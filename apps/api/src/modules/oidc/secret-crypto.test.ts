import { describe, expect, it } from "vitest";

import { decryptClientSecret, encryptClientSecret, parseEncryptionKey } from "./secret-crypto.js";

const KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

describe("client secret encryption", () => {
  it("round-trips a secret with AES-256-GCM", () => {
    const encrypted = encryptClientSecret("super-secret-value", KEY);

    expect(encrypted).not.toContain("super-secret-value");
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(decryptClientSecret(encrypted, KEY)).toBe("super-secret-value");
  });

  it("produces a different ciphertext for each encryption", () => {
    expect(encryptClientSecret("same", KEY)).not.toBe(encryptClientSecret("same", KEY));
  });

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptClientSecret("super-secret-value", KEY);
    const parts = encrypted.split(".");
    const ciphertext = parts[3] ?? "";
    const tampered = [...parts.slice(0, 3), `${ciphertext.slice(0, -1)}A`].join(".");

    expect(() => decryptClientSecret(tampered, KEY)).toThrow();
  });

  it("rejects an invalid key length", () => {
    expect(() => parseEncryptionKey("abcd")).toThrow(/32 bytes/);
  });
});
