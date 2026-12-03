import cookieParser from "cookie-parser";
import express, { type Express } from "express";
import helmet from "helmet";

import type { DatabaseClient } from "@spark-pass/database";

import type { RedisClient } from "./lib/redis.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { AuditService } from "./modules/auth/audit.service.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { createAuthRouter } from "./modules/auth/auth.router.js";
import { FlarumBridgeClient } from "./modules/auth/flarum-bridge-client.js";
import { LoginRateLimiter, type LoginRateLimitOptions } from "./modules/auth/login-rate-limiter.js";
import { SessionService } from "./modules/auth/session.service.js";
import { createWebhookRouter } from "./modules/webhooks/webhook.router.js";
import { healthRouter } from "./routes/health.js";

export interface AppOptions {
  webhookSecret?: string;
  database?: DatabaseClient;
  redis?: RedisClient;
  bridgeUrl?: string;
  bridgeSecret?: string;
  secureCookies?: boolean;
  trustProxy?: boolean;
  loginRateLimit?: Partial<LoginRateLimitOptions>;
}

/**
 * Builds the Express application without starting a listener, so tests can
 * exercise real HTTP behaviour through Supertest.
 */
export function createApp(options: AppOptions = {}): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", options.trustProxy ?? false);
  app.use(helmet());
  app.use(cookieParser());
  app.use(
    express.json({
      limit: "100kb",
      verify: (request, _response, buffer) => {
        (request as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
      },
    }),
  );
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));

  app.use("/api", healthRouter);

  if (options.database && options.redis && options.bridgeUrl && options.bridgeSecret) {
    const sessions = new SessionService(options.database);
    const audit = new AuditService(options.database);
    const limiter = new LoginRateLimiter(options.redis, options.loginRateLimit);
    const bridge = new FlarumBridgeClient(options.bridgeUrl, options.bridgeSecret);
    const auth = new AuthService(options.database, bridge, sessions, limiter, audit);

    app.use(
      "/api",
      createAuthRouter({
        sessions,
        auth,
        audit,
        secureCookies: options.secureCookies ?? false,
      }),
    );
  }

  if (options.webhookSecret && options.database) {
    app.use("/internal/webhooks", createWebhookRouter(options.database, options.webhookSecret));
  } else {
    app.post("/internal/webhooks/flarum", (_request, response) => {
      response.status(503).json({ error: "webhook_not_configured" });
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
