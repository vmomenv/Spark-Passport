import { describe, expect, it } from "vitest";

import { loadConfig } from "./env.js";

const validEnv = {
  NODE_ENV: "test",
  API_PORT: "3000",
  OIDC_ISSUER: "http://localhost:3000",
  APP_URL: "http://localhost:5173",
  DATABASE_URL: "postgresql://spark_pass:secret@localhost:5432/spark_pass?schema=public",
  REDIS_URL: "redis://localhost:6379",
  SESSION_SECRET: "0123456789abcdef0123456789abcdef",
  FLARUM_WEBHOOK_SECRET: "fedcba9876543210fedcba9876543210",
  FLARUM_BRIDGE_URL: "http://localhost:8080",
  FLARUM_BRIDGE_SECRET: "0123456789abcdef0123456789abcdef",
  CLIENT_SECRET_ENCRYPTION_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
};

describe("loadConfig", () => {
  it("parses a valid environment", () => {
    const config = loadConfig(validEnv);

    expect(config.API_PORT).toBe(3000);
    expect(config.TRUST_PROXY).toBe(false);
    expect(config.NODE_ENV).toBe("test");
  });

  it("rejects a short session secret", () => {
    expect(() => loadConfig({ ...validEnv, SESSION_SECRET: "too-short" })).toThrow();
  });

  it("rejects an invalid database URL", () => {
    expect(() => loadConfig({ ...validEnv, DATABASE_URL: "not-a-url" })).toThrow();
  });

  it("enables proxy trust only for the explicit string true", () => {
    expect(loadConfig({ ...validEnv, TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
    expect(loadConfig({ ...validEnv, TRUST_PROXY: "false" }).TRUST_PROXY).toBe(false);
  });
});
