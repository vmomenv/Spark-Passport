import { createHash, createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { Redis } from "ioredis";
import { createDatabaseClient, type DatabaseClient } from "@spark-pass/database";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../../app.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const testRedisUrl = process.env.TEST_REDIS_URL;
const describeIntegration = testDatabaseUrl && testRedisUrl ? describe : describe.skip;

const BRIDGE_SECRET = "0123456789abcdef0123456789abcdef";
const WEBHOOK_SECRET = "fedcba9876543210fedcba9876543210";

const bridgeUsers: Record<string, { password: string; suspended?: boolean }> = {
  alice: { password: "correct horse" },
  alice_at_example: { password: "correct horse" },
  bob: { password: "bob password", suspended: true },
};

function bridgeUserPayload(username: string) {
  return {
    id: username === "alice" ? "1024" : "2048",
    username,
    email: username === "alice" ? "alice@example.com" : "bob@example.com",
    email_verified: true,
    avatar: null,
    status: "active",
  };
}

function startBridgeStub(): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(Buffer.from(chunk));
    }
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const timestamp = String(request.headers["x-spark-pass-timestamp"] ?? "");
    const requestId = String(request.headers["x-spark-pass-request-id"] ?? "");
    const signature = String(request.headers["x-spark-pass-signature"] ?? "");
    const canonical = [
      timestamp,
      requestId,
      (request.method ?? "POST").toUpperCase(),
      request.url ?? "/",
      createHash("sha256").update(rawBody).digest("hex"),
    ].join("\n");
    const expected = createHmac("sha256", BRIDGE_SECRET).update(canonical).digest("hex");

    if (!timestamp || !requestId || signature !== expected) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ success: false, error: { code: "unauthorized" } }));
      return;
    }

    const body = JSON.parse(rawBody) as { identification?: string; password?: string };
    const identification = body.identification ?? "";
    const username = identification === "alice@example.com" ? "alice" : identification;
    const account = bridgeUsers[username];

    if (!account || account.password !== body.password) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          success: false,
          error: { code: "invalid_credentials", message: "Invalid credentials." },
        }),
      );
      return;
    }

    if (account.suspended) {
      response.writeHead(403, { "content-type": "application/json" });
      response.end(JSON.stringify({ success: false, error: { code: "account_suspended" } }));
      return;
    }

    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ success: true, user: bridgeUserPayload(username) }));
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}` });
    });
  });
}

describeIntegration("authentication and sessions", () => {
  let database: DatabaseClient;
  let redis: Redis;
  let app: ReturnType<typeof createApp>;
  let bridge: { server: Server; baseUrl: string };

  beforeAll(async () => {
    database = createDatabaseClient({
      datasources: { db: { url: testDatabaseUrl } },
    });
    redis = new Redis(testRedisUrl);
    bridge = await startBridgeStub();
    app = createApp({
      database,
      redis,
      webhookSecret: WEBHOOK_SECRET,
      bridgeUrl: bridge.baseUrl,
      bridgeSecret: BRIDGE_SECRET,
      secureCookies: false,
      loginRateLimit: { ipLimit: 5, accountLimit: 3, windowSeconds: 900 },
    });
  });

  beforeEach(async () => {
    await database.$executeRawUnsafe(
      'TRUNCATE TABLE "login_sessions", "audit_logs", "webhook_events", "users" CASCADE',
    );
    await redis.flushdb();
  });

  afterAll(async () => {
    bridge.server.close();
    await redis.quit();
    await database.$disconnect();
  });

  async function csrf(agent: ReturnType<typeof request.agent>) {
    const response = await agent.get("/api/auth/csrf");
    expect(response.status).toBe(200);
    return response.body.csrfToken as string;
  }

  async function login(
    agent: ReturnType<typeof request.agent>,
    identification = "alice",
    password = "correct horse",
  ) {
    const token = await csrf(agent);
    return agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", token)
      .send({ identification, password });
  }

  it("issues a login CSRF token cookie", async () => {
    const agent = request.agent(app);
    const response = await agent.get("/api/auth/csrf");

    expect(response.status).toBe(200);
    expect(response.body.csrfToken).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    const cookies = response.headers["set-cookie"] as unknown as string[];
    expect(cookies.join(";")).toContain("spark_pass_csrf=");
    expect(cookies.join(";")).toContain("SameSite=Lax");
  });

  it("logs in, creates a session and writes an audit log", async () => {
    const agent = request.agent(app);
    const response = await login(agent);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({
      username: "alice",
      email: "alice@example.com",
    });

    const cookies = (response.headers["set-cookie"] as unknown as string[]).join(";");
    expect(cookies).toContain("spark_pass_session=");
    expect(cookies).toContain("HttpOnly");
    expect(cookies).toContain("SameSite=Lax");

    await expect(database.loginSession.count()).resolves.toBe(1);
    await expect(
      database.auditLog.count({ where: { action: "auth.login_succeeded" } }),
    ).resolves.toBe(1);
  });

  it("rejects a wrong password with a uniform error and no session", async () => {
    const agent = request.agent(app);
    const response = await login(agent, "alice", "wrong");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: "invalid_credentials",
      message: "Invalid username/email or password.",
    });
    await expect(database.loginSession.count()).resolves.toBe(0);
    await expect(database.auditLog.count({ where: { action: "auth.login_failed" } })).resolves.toBe(
      1,
    );
  });

  it("rate limits repeated account failures", async () => {
    const agent = request.agent(app);
    const token = await csrf(agent);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", token)
        .send({ identification: "alice", password: "wrong" });
      expect(response.status).toBe(401);
    }

    const blocked = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", token)
      .send({ identification: "alice", password: "correct horse" });

    expect(blocked.status).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
    await expect(database.loginSession.count()).resolves.toBe(0);
  });

  it("rejects a suspended Flarum account and revokes existing sessions", async () => {
    const existingUser = await database.user.create({
      data: {
        username: "bob",
        displayName: "bob",
        email: "bob@example.com",
        emailVerified: true,
      },
    });
    await database.loginSession.create({
      data: {
        userId: existingUser.id,
        sessionTokenHash: "a".repeat(64),
        csrfTokenHash: "b".repeat(64),
        idleExpiresAt: new Date(Date.now() + 60_000),
        absoluteExpiresAt: new Date(Date.now() + 120_000),
      },
    });

    const agent = request.agent(app);
    const response = await login(agent, "bob", "bob password");

    expect(response.status).toBe(403);
    await expect(database.loginSession.count({ where: { revokedAt: null } })).resolves.toBe(0);
    await expect(
      database.auditLog.count({ where: { action: "auth.login_blocked" } }),
    ).resolves.toBe(1);
  });

  it("requires CSRF for login", async () => {
    const agent = request.agent(app);
    const response = await agent
      .post("/api/auth/login")
      .send({ identification: "alice", password: "correct horse" });

    expect(response.status).toBe(403);
    await expect(database.loginSession.count()).resolves.toBe(0);
  });

  it("returns the current user and device list", async () => {
    const agent = request.agent(app);
    await login(agent);

    const me = await agent.get("/api/me");
    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe("alice");

    const sessions = await agent.get("/api/me/sessions");
    expect(sessions.status).toBe(200);
    expect(sessions.body.sessions).toHaveLength(1);
    expect(sessions.body.sessions[0].current).toBe(true);
  });

  it("rejects unauthenticated access to /api/me", async () => {
    const response = await request(app).get("/api/me");
    expect(response.status).toBe(401);
  });

  it("requires CSRF to log out and revokes the session", async () => {
    const agent = request.agent(app);
    const loginResponse = await login(agent);
    const token = loginResponse.body.csrfToken as string;

    const missing = await agent.post("/api/auth/logout");
    expect(missing.status).toBe(403);

    const session = await database.loginSession.findFirstOrThrow();

    const logout = await agent.post("/api/auth/logout").set("X-CSRF-Token", token);

    expect(logout.status).toBe(200);
    await expect(
      database.loginSession.findUniqueOrThrow({ where: { id: session.id } }),
    ).resolves.toMatchObject({ revokedAt: expect.any(Date) });
    await expect(agent.get("/api/me")).resolves.toMatchObject({ status: 401 });
  });

  it("revokes a single device session", async () => {
    const agent = request.agent(app);
    const loginResponse = await login(agent);
    const token = loginResponse.body.csrfToken as string;
    const sessions = await agent.get("/api/me/sessions");
    const sessionId = sessions.body.sessions[0].id as string;

    const response = await agent.delete(`/api/me/sessions/${sessionId}`).set("X-CSRF-Token", token);

    expect(response.status).toBe(200);
    await expect(agent.get("/api/me")).resolves.toMatchObject({ status: 401 });
  });

  it("rejects and revokes an expired idle session", async () => {
    const agent = request.agent(app);
    await login(agent);

    const session = await database.loginSession.findFirstOrThrow();
    await database.loginSession.update({
      where: { id: session.id },
      data: { idleExpiresAt: new Date(Date.now() - 1000) },
    });

    const response = await agent.get("/api/me");
    expect(response.status).toBe(401);

    const updated = await database.loginSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    expect(updated.revokedAt).not.toBeNull();
    expect(updated.revokeReason).toBe("expired");
  });

  it("revokes all sessions through the webhook when a user is suspended", async () => {
    const agent = request.agent(app);
    await login(agent);

    const body = JSON.stringify({
      event: "user.suspended",
      event_id: "event-suspend-0001",
      occurred_at: new Date().toISOString(),
      data: {
        user: {
          id: "1024",
          username: "alice",
          email: "alice@example.com",
          email_verified: true,
          avatar: null,
          status: "suspended",
        },
      },
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", WEBHOOK_SECRET)
      .update(`${timestamp}.${body}`)
      .digest("hex");

    const webhook = await request(app)
      .post("/internal/webhooks/flarum")
      .set("Content-Type", "application/json")
      .set("X-Spark-Pass-Event", "user.suspended")
      .set("X-Spark-Pass-Request-Id", "event-suspend-0001")
      .set("X-Spark-Pass-Timestamp", timestamp)
      .set("X-Spark-Pass-Signature", signature)
      .send(body);

    expect(webhook.status).toBe(202);
    await expect(database.loginSession.count({ where: { revokedAt: null } })).resolves.toBe(0);
    await expect(agent.get("/api/me")).resolves.toMatchObject({ status: 401 });
  });
});
