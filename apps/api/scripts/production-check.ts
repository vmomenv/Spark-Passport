import "./load-env.js";

import { createDatabaseClient } from "@spark-pass/database";

import { loadConfig } from "../src/config/env.js";
import { createRedisClient } from "../src/lib/redis.js";

const errors: string[] = [];

let config: ReturnType<typeof loadConfig>;

try {
  config = loadConfig();
} catch (error) {
  console.error("Environment validation failed:");
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

if (config.NODE_ENV !== "production") {
  errors.push("NODE_ENV must be production.");
}

for (const [name, value] of [
  ["APP_URL", config.APP_URL],
  ["OIDC_ISSUER", config.OIDC_ISSUER],
] as const) {
  if (!value.startsWith("https://")) {
    errors.push(`${name} must use HTTPS in production.`);
  }
}

for (const [name, value] of [
  ["SESSION_SECRET", config.SESSION_SECRET],
  ["FLARUM_WEBHOOK_SECRET", config.FLARUM_WEBHOOK_SECRET],
  ["FLARUM_BRIDGE_SECRET", config.FLARUM_BRIDGE_SECRET],
  ["POSTGRES_PASSWORD", process.env.POSTGRES_PASSWORD ?? ""],
] as const) {
  if (!value || value.length < 32) {
    errors.push(`${name} must be at least 32 characters.`);
  }
  if (value.includes("change-me") || value.includes("local-")) {
    errors.push(`${name} looks like a placeholder or local test value.`);
  }
}

if (!/^[0-9a-f]{64}$/.test(config.CLIENT_SECRET_ENCRYPTION_KEY)) {
  errors.push("CLIENT_SECRET_ENCRYPTION_KEY must be 64 lowercase hex characters.");
}

if (errors.length > 0) {
  console.error("Production preflight failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const database = createDatabaseClient();
const redis = createRedisClient(config.REDIS_URL);

try {
  await database.$queryRaw`SELECT 1`;
  await redis.connect();
  const pong = await redis.ping();

  if (pong !== "PONG") {
    throw new Error("Redis did not respond with PONG.");
  }

  console.log("Production preflight passed: environment, database and Redis are ready.");
} catch (error) {
  console.error("Production connectivity check failed:");
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await redis.quit().catch(() => undefined);
  await database.$disconnect();
}
