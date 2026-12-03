import cookieParser from "cookie-parser";
import express, { type Express } from "express";
import helmet from "helmet";

import type { DatabaseClient } from "@spark-pass/database";
import type Provider from "oidc-provider";

import type { RedisClient } from "./lib/redis.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { AuditService } from "./modules/auth/audit.service.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { createAuthRouter } from "./modules/auth/auth.router.js";
import { createAdminRouter } from "./modules/admin/admin.router.js";
import { createClientAdminRouter } from "./modules/admin/client-admin.router.js";
import { FlarumBridgeClient } from "./modules/auth/flarum-bridge-client.js";
import { LoginRateLimiter, type LoginRateLimitOptions } from "./modules/auth/login-rate-limiter.js";
import { SessionService } from "./modules/auth/session.service.js";
import { createInteractionRouter } from "./modules/oidc/interaction.router.js";
import type { OidcProviderManager } from "./modules/oidc/manager.js";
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
  oidcProvider?: Provider;
  oidcManager?: OidcProviderManager;
  clientSecretEncryptionKey?: string;
}

const OIDC_EXACT_PATHS = new Set([
  "/auth",
  "/token",
  "/userinfo",
  "/revoke",
  "/introspect",
  "/jwks",
  "/session/end",
]);

function isOidcRequest(path: string): boolean {
  return (
    OIDC_EXACT_PATHS.has(path) || path.startsWith("/auth/") || path.startsWith("/.well-known/")
  );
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

  if (process.env.NODE_ENV !== "test") {
    app.use((request, response, next) => {
      const startedAt = Date.now();
      response.on("finish", () => {
        console.log(
          JSON.stringify({
            level: "info",
            message: "http_request",
            method: request.method,
            path: request.path,
            status: response.statusCode,
            durationMs: Date.now() - startedAt,
          }),
        );
      });
      next();
    });
  }
  app.use(cookieParser());

  const getOidcProvider = options.oidcManager
    ? () => options.oidcManager!.provider
    : options.oidcProvider
      ? () => options.oidcProvider!
      : undefined;

  if (getOidcProvider) {
    app.use((request, response, next) => {
      if (isOidcRequest(request.path)) {
        getOidcProvider().callback()(request, response);
        return;
      }
      next();
    });
  }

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

  if (options.database && options.redis) {
    app.get("/api/health/ready", async (_request, response) => {
      try {
        await options.database!.$queryRaw`SELECT 1`;
        const redisOk = (await options.redis!.ping()) === "PONG";

        if (!redisOk) {
          response.status(503).json({ status: "not_ready", database: true, redis: false });
          return;
        }

        response.json({ status: "ready", database: true, redis: true });
      } catch {
        response.status(503).json({ status: "not_ready" });
      }
    });
  }

  let sessions: SessionService | undefined;

  if (options.database && options.redis && options.bridgeUrl && options.bridgeSecret) {
    sessions = new SessionService(options.database);
    const audit = new AuditService(options.database);
    const limiter = new LoginRateLimiter(options.redis, options.loginRateLimit);
    const bridge = new FlarumBridgeClient(options.bridgeUrl, options.bridgeSecret);
    const auth = new AuthService(options.database, bridge, sessions, limiter, audit);

    app.use(
      "/api",
      createAuthRouter({
        database: options.database,
        sessions,
        auth,
        audit,
        secureCookies: options.secureCookies ?? false,
      }),
    );
  }

  if (getOidcProvider && sessions) {
    app.use(
      "/interaction",
      createInteractionRouter({
        database: options.database!,
        getProvider: getOidcProvider,
        sessions,
        secureCookies: options.secureCookies ?? false,
      }),
    );
  }

  if (options.oidcManager && options.database && options.clientSecretEncryptionKey && sessions) {
    app.use(
      "/api/admin",
      createClientAdminRouter({
        database: options.database,
        encryptionKey: options.clientSecretEncryptionKey,
        manager: options.oidcManager,
        sessions,
        audit: new AuditService(options.database),
        secureCookies: options.secureCookies ?? false,
      }),
    );

    app.use(
      "/api/admin",
      createAdminRouter({
        database: options.database,
        redis: options.redis!,
        sessions,
        audit: new AuditService(options.database),
        manager: options.oidcManager,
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
