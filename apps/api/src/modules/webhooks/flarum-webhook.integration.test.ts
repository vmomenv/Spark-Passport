import { createHmac } from "node:crypto";

import { createDatabaseClient, type DatabaseClient } from "@spark-pass/database";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../../app.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeIntegration = testDatabaseUrl ? describe : describe.skip;

const WEBHOOK_SECRET = "0123456789abcdef0123456789abcdef";
const EVENT_ID = "event-1234567890";

interface UserOverrides {
  id?: string;
  username?: string;
  email?: string;
  email_verified?: boolean;
  avatar?: string | null;
  status?: "active" | "suspended" | "deleted";
}

function userPayload(overrides: UserOverrides = {}) {
  return {
    id: "1024",
    username: "spark_user",
    email: "user@example.com",
    email_verified: true,
    avatar: null,
    status: "active" as const,
    ...overrides,
  };
}

function webhookPayload(event = "user.created", eventId = EVENT_ID, user: UserOverrides = {}) {
  return {
    event,
    event_id: eventId,
    occurred_at: "2026-12-03T12:00:00+00:00",
    data: { user: userPayload(user) },
  };
}

function sign(secret: string, timestamp: string, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

describeIntegration("Flarum webhook endpoint", () => {
  let database: DatabaseClient;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    database = createDatabaseClient({
      datasources: { db: { url: testDatabaseUrl } },
    });
    app = createApp({ webhookSecret: WEBHOOK_SECRET, database });
  });

  beforeEach(async () => {
    await database.$executeRawUnsafe('TRUNCATE TABLE "webhook_events", "users" CASCADE');
  });

  afterAll(async () => {
    await database.$disconnect();
  });

  function sendWebhook(input: {
    payload: unknown;
    event?: string;
    eventId?: string;
    timestamp?: string;
    secret?: string;
  }) {
    const body = JSON.stringify(input.payload);
    const timestamp = input.timestamp ?? String(Math.floor(Date.now() / 1000));
    const payload = input.payload as { event?: string; event_id?: string };
    const event = input.event ?? payload.event ?? "";
    const eventId = input.eventId ?? payload.event_id ?? "";

    return request(app)
      .post("/internal/webhooks/flarum")
      .set("Content-Type", "application/json")
      .set("X-Spark-Pass-Event", event)
      .set("X-Spark-Pass-Request-Id", eventId)
      .set("X-Spark-Pass-Timestamp", timestamp)
      .set("X-Spark-Pass-Signature", sign(input.secret ?? WEBHOOK_SECRET, timestamp, body))
      .send(body);
  }

  it("accepts a valid user.created event and creates the mapped user", async () => {
    const response = await sendWebhook({ payload: webhookPayload() });

    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({ status: "processed", event_id: EVENT_ID });

    const event = await database.webhookEvent.findUniqueOrThrow({
      where: {
        provider_externalEventId: { provider: "flarum", externalEventId: EVENT_ID },
      },
    });
    expect(event.status).toBe("processed");
    expect(event.processedAt).not.toBeNull();

    await expect(database.user.count()).resolves.toBe(1);
    await expect(database.externalIdentity.count()).resolves.toBe(1);
  });

  it("treats a repeated event id as an idempotent duplicate", async () => {
    await sendWebhook({ payload: webhookPayload() });
    const duplicate = await sendWebhook({ payload: webhookPayload() });

    expect(duplicate.status).toBe(200);
    expect(duplicate.body).toMatchObject({ status: "duplicate" });
    await expect(database.webhookEvent.count()).resolves.toBe(1);
    await expect(database.user.count()).resolves.toBe(1);
  });

  it("rejects an invalid signature without storing the event", async () => {
    const response = await sendWebhook({
      payload: webhookPayload(),
      secret: "ffffffffffffffffffffffffffffffff",
    });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthorized" });
    await expect(database.webhookEvent.count()).resolves.toBe(0);
    await expect(database.user.count()).resolves.toBe(0);
  });

  it("rejects a stale timestamp", async () => {
    const response = await sendWebhook({
      payload: webhookPayload(),
      timestamp: String(Math.floor(Date.now() / 1000) - 1000),
    });

    expect(response.status).toBe(401);
    await expect(database.webhookEvent.count()).resolves.toBe(0);
  });

  it("rejects an event header that does not match the payload", async () => {
    const response = await sendWebhook({
      payload: webhookPayload("user.created"),
      event: "user.updated",
    });

    expect(response.status).toBe(401);
    await expect(database.webhookEvent.count()).resolves.toBe(0);
  });

  it("applies a user.updated event", async () => {
    await sendWebhook({ payload: webhookPayload() });

    const response = await sendWebhook({
      payload: webhookPayload("user.updated", "event-update-0001", {
        username: "renamed_user",
        email: "renamed@example.com",
        email_verified: false,
        avatar: "https://bbs.spark-app.store/avatar.png",
        status: "suspended",
      }),
    });

    expect(response.status).toBe(202);

    const user = await database.user.findUniqueOrThrow({
      where: { email: "renamed@example.com" },
    });
    expect(user).toMatchObject({
      username: "renamed_user",
      emailVerified: false,
      avatarUrl: "https://bbs.spark-app.store/avatar.png",
      status: "suspended",
    });
  });

  it("marks the mapped user deleted on user.deleted", async () => {
    await sendWebhook({ payload: webhookPayload() });

    const response = await sendWebhook({
      payload: webhookPayload("user.deleted", "event-delete-0001", { status: "deleted" }),
    });

    expect(response.status).toBe(202);

    const user = await database.user.findFirstOrThrow();
    expect(user.status).toBe("deleted");
  });

  it("rejects an invalid payload after a valid signature", async () => {
    const response = await sendWebhook({
      payload: { event: "user.created" },
      event: "user.created",
      eventId: "event-invalid-0001",
    });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_payload" });
    await expect(database.webhookEvent.count()).resolves.toBe(0);
  });
});
