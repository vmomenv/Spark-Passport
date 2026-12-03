import { Router, type Request } from "express";

import type { DatabaseClient } from "@spark-pass/database";

import {
  FlarumWebhookService,
  WebhookAuthError,
  WebhookValidationError,
} from "./flarum-webhook.service.js";

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

export function createWebhookRouter(database: DatabaseClient, secret: string): Router {
  const router: Router = Router();
  const service = new FlarumWebhookService(database, secret);

  router.post("/flarum", async (request: RawBodyRequest, response) => {
    const rawBody = request.rawBody;

    if (!rawBody) {
      response.status(400).json({ error: "invalid_payload" });
      return;
    }

    try {
      const result = await service.receive({
        secret,
        rawBody,
        body: request.body,
        headers: {
          event: request.get("X-Spark-Pass-Event") ?? "",
          eventId: request.get("X-Spark-Pass-Request-Id") ?? "",
          timestamp: request.get("X-Spark-Pass-Timestamp") ?? "",
          signature: request.get("X-Spark-Pass-Signature") ?? "",
        },
      });

      response.status(result.status === "duplicate" ? 200 : 202).json({
        status: result.status,
        event_id: result.eventId,
      });
    } catch (error) {
      if (error instanceof WebhookAuthError || error instanceof WebhookValidationError) {
        response.status(error.status).json({ error: error.code });
        return;
      }

      throw error;
    }
  });

  return router;
}
