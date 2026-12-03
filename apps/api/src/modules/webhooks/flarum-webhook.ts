import { createHmac, timingSafeEqual } from "node:crypto";

import { z } from "zod";

const webhookEventSchema = z.enum([
  "user.created",
  "user.updated",
  "user.suspended",
  "user.unsuspended",
  "user.deleted",
]);

const webhookUserSchema = z.object({
  id: z.string().regex(/^\d+$/, "Flarum user id must be numeric"),
  username: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  email_verified: z.boolean(),
  avatar: z.string().trim().pipe(z.url()).nullable(),
  status: z.enum(["active", "suspended", "deleted"]),
});

export const flarumWebhookSchema = z.object({
  event: webhookEventSchema,
  event_id: z.string().min(8).max(128),
  occurred_at: z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "occurred_at must be an ISO 8601 timestamp",
  }),
  data: z.object({
    user: webhookUserSchema,
  }),
});

export type FlarumWebhookPayload = z.infer<typeof flarumWebhookSchema>;

export const WEBHOOK_MAX_CLOCK_SKEW_SECONDS = 300;

export class WebhookAuthError extends Error {
  readonly status = 401;
  readonly code = "unauthorized";

  constructor(message: string) {
    super(message);
    this.name = "WebhookAuthError";
  }
}

export class WebhookValidationError extends Error {
  readonly status = 400;
  readonly code = "invalid_payload";

  constructor(message = "The webhook payload is invalid.") {
    super(message);
    this.name = "WebhookValidationError";
  }
}

export function computeWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: Buffer,
): string {
  return createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest("hex");
}

export function verifyWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: Buffer,
  provided: string,
): boolean {
  const expected = computeWebhookSignature(secret, timestamp, rawBody);
  const normalized = provided.trim().toLowerCase();

  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    return false;
  }

  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(normalized, "hex"));
}

export function verifyWebhookTimestampAndSignature(input: {
  secret: string;
  rawBody: Buffer;
  timestamp: string;
  signature: string;
  nowSeconds?: number;
}): void {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (!/^\d{10}$/.test(input.timestamp)) {
    throw new WebhookAuthError("Invalid timestamp.");
  }

  if (Math.abs(now - Number(input.timestamp)) > WEBHOOK_MAX_CLOCK_SKEW_SECONDS) {
    throw new WebhookAuthError("Stale timestamp.");
  }

  if (!verifyWebhookSignature(input.secret, input.timestamp, input.rawBody, input.signature)) {
    throw new WebhookAuthError("Invalid signature.");
  }
}

export function verifyWebhookHeaders(input: {
  secret: string;
  rawBody: Buffer;
  timestamp: string;
  signature: string;
  event: string;
  eventId: string;
  payload: FlarumWebhookPayload;
  nowSeconds?: number;
}): void {
  verifyWebhookTimestampAndSignature(input);

  if (input.event !== input.payload.event) {
    throw new WebhookAuthError("Event header does not match the payload.");
  }

  if (input.eventId !== input.payload.event_id) {
    throw new WebhookAuthError("Request id does not match the payload.");
  }
}
