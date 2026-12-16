import "dotenv/config";

import { createServer } from "node:http";

import { createDatabaseClient } from "@spark-pass/database";

import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { createRedisClient } from "./lib/redis.js";
import { OidcProviderManager } from "./modules/oidc/manager.js";

const config = loadConfig();
const database = createDatabaseClient();
const redis = createRedisClient(config.REDIS_URL);
await redis.connect();
const oidcManager = new OidcProviderManager({
  database,
  issuer: config.OIDC_ISSUER,
  sessionSecret: config.SESSION_SECRET,
  clientSecretEncryptionKey: config.CLIENT_SECRET_ENCRYPTION_KEY,
  secureCookies: config.NODE_ENV === "production",
  trustProxy: config.TRUST_PROXY,
  webUrl: config.APP_URL,
});
await oidcManager.initialize();
const app = createApp({
  webhookSecret: config.FLARUM_WEBHOOK_SECRET,
  database,
  redis,
  bridgeUrl: config.FLARUM_BRIDGE_URL,
  bridgeSecret: config.FLARUM_BRIDGE_SECRET,
  secureCookies: config.NODE_ENV === "production",
  trustProxy: config.TRUST_PROXY,
  oidcManager,
  clientSecretEncryptionKey: config.CLIENT_SECRET_ENCRYPTION_KEY,
});
const server = createServer(app);

server.listen(config.API_PORT, () => {
  console.log(
    JSON.stringify({
      level: "info",
      message: "spark-pass-api listening",
      port: config.API_PORT,
      environment: config.NODE_ENV,
    }),
  );
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  console.log(JSON.stringify({ level: "info", message: "shutting down", signal }));

  server.close(async (error) => {
    await redis.quit();
    await database.$disconnect();

    if (error) {
      console.error(JSON.stringify({ level: "error", message: "shutdown failed" }));
      process.exit(1);
    }

    process.exit(0);
  });
}

process.on("SIGTERM", (signal) => {
  void shutdown(signal);
});
process.on("SIGINT", (signal) => {
  void shutdown(signal);
});
