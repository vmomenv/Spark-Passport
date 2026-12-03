import { z } from "zod";

const booleanFromString = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  OIDC_ISSUER: z.url(),
  APP_URL: z.url(),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  FLARUM_WEBHOOK_SECRET: z.string().min(32, "FLARUM_WEBHOOK_SECRET must be at least 32 characters"),
  FLARUM_BRIDGE_URL: z.url(),
  FLARUM_BRIDGE_SECRET: z.string().min(32, "FLARUM_BRIDGE_SECRET must be at least 32 characters"),
  CLIENT_SECRET_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-f]{64}$/, "CLIENT_SECRET_ENCRYPTION_KEY must be 64 lowercase hex characters"),
  TRUST_PROXY: booleanFromString,
});

export type AppConfig = Readonly<z.infer<typeof envSchema>>;

/**
 * Validates process environment at startup. This is intentionally not executed
 * at module import time so builds and unit tests do not require real secrets.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return envSchema.parse(env);
}
