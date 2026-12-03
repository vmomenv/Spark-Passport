import express, { type Express, type Request } from "express";
import helmet from "helmet";

import type { DatabaseClient } from "@spark-pass/database";

import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { createWebhookRouter } from "./modules/webhooks/webhook.router.js";
import { healthRouter } from "./routes/health.js";

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

export interface AppOptions {
  webhookSecret?: string;
  database?: DatabaseClient;
}

/**
 * Builds the Express application without starting a listener, so tests can
 * exercise real HTTP behaviour through Supertest.
 */
export function createApp(options: AppOptions = {}): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    express.json({
      limit: "100kb",
      verify: (request, _response, buffer) => {
        (request as RawBodyRequest).rawBody = Buffer.from(buffer);
      },
    }),
  );
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));

  app.use("/api", healthRouter);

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
