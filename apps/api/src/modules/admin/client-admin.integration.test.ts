import { Redis } from "ioredis";
import { createDatabaseClient, type DatabaseClient } from "@spark-pass/database";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../../app.js";
import { SessionService } from "../auth/session.service.js";
import { OidcProviderManager } from "../oidc/manager.js";
import { decryptClientSecret } from "../oidc/secret-crypto.js";
import { hashSecret } from "./client-admin.service.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const testRedisUrl = process.env.TEST_REDIS_URL;
const describeIntegration = testDatabaseUrl && testRedisUrl ? describe : describe.skip;

const ISSUER = "http://localhost:3000";
const ENCRYPTION_KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

interface TestSession {
  token: string;
  csrfToken: string;
}

describeIntegration("OAuth client administration", () => {
  let database: DatabaseClient;
  let redis: Redis;
  let app: ReturnType<typeof createApp>;
  let manager: OidcProviderManager;
  let adminSession: TestSession;
  let userSession: TestSession;

  beforeAll(async () => {
    database = createDatabaseClient({
      datasources: { db: { url: testDatabaseUrl } },
    });
    redis = new Redis(testRedisUrl);
    const sessions = new SessionService(database);

    await database.oAuthClient.deleteMany({});
    await database.user.deleteMany({
      where: { username: { in: ["admin_test", "normal_test"] } },
    });
    const admin = await database.user.create({
      data: {
        username: "admin_test",
        displayName: "Admin",
        email: "admin-test@example.com",
        emailVerified: true,
        isAdmin: true,
      },
    });
    const user = await database.user.create({
      data: {
        username: "normal_test",
        displayName: "Normal",
        email: "normal-test@example.com",
        emailVerified: true,
      },
    });
    adminSession = await sessions.create(admin.id, "admin-test");
    userSession = await sessions.create(user.id, "user-test");

    manager = new OidcProviderManager({
      database,
      issuer: ISSUER,
      sessionSecret: "session-secret-0123456789abcdef0123456789abcdef",
      clientSecretEncryptionKey: ENCRYPTION_KEY,
      secureCookies: false,
    });
    await manager.initialize();

    app = createApp({
      database,
      redis,
      bridgeUrl: "http://127.0.0.1:1",
      bridgeSecret: "bridge-secret-0123456789abcdef0123456789abcdef",
      webhookSecret: "webhook-secret-0123456789abcdef0123456789abcdef",
      secureCookies: false,
      oidcManager: manager,
      clientSecretEncryptionKey: ENCRYPTION_KEY,
    });
  });

  beforeEach(async () => {
    await database.oAuthClient.deleteMany({});
    await database.$executeRawUnsafe('TRUNCATE TABLE "audit_logs" CASCADE');
    await database.$executeRawUnsafe('TRUNCATE TABLE "oidc_payloads" CASCADE');
  });

  afterAll(async () => {
    await redis.quit();
    await database.$disconnect();
  });

  function http() {
    return {
      get: (path: string) => request(app).get(path).set("Host", "localhost:3000"),
      post: (path: string) => request(app).post(path).set("Host", "localhost:3000"),
      patch: (path: string) => request(app).patch(path).set("Host", "localhost:3000"),
      delete: (path: string) => request(app).delete(path).set("Host", "localhost:3000"),
    };
  }

  function as(session: TestSession) {
    return {
      Cookie: `spark_pass_session=${session.token}; spark_pass_csrf=${session.csrfToken}`,
      "X-CSRF-Token": session.csrfToken,
    };
  }

  function clientBody(overrides: Record<string, unknown> = {}) {
    return {
      name: "Spark Store",
      description: "Store client",
      clientType: "confidential",
      allowedScopes: ["openid", "profile", "email", "offline_access"],
      redirectUris: ["http://localhost:3000/cb", "https://store.example/cb"],
      ...overrides,
    };
  }

  it("requires authentication and an administrator", async () => {
    expect((await http().get("/api/admin/clients")).status).toBe(401);

    const forbidden = await http().get("/api/admin/clients").set(as(userSession));
    expect(forbidden.status).toBe(403);

    const audit = await database.auditLog.findFirst({
      where: { action: "admin.access_denied" },
    });
    expect(audit).not.toBeNull();

    const allowed = await http().get("/api/admin/clients").set(as(adminSession));
    expect(allowed.status).toBe(200);
    expect(allowed.body.clients).toEqual([]);
  });

  it("creates a client, shows the secret once and stores no plaintext", async () => {
    const response = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody());

    expect(response.status).toBe(201);
    expect(response.body.client.clientId).toMatch(/^sp-/);
    expect(response.body.client_secret).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(response.body.client).not.toHaveProperty("clientSecret");
    expect(response.body.client).not.toHaveProperty("clientSecretHash");

    const stored = await database.oAuthClient.findUniqueOrThrow({
      where: { id: response.body.client.id },
    });

    expect(stored.clientSecretHash).toBe(hashSecret(response.body.client_secret as string));
    expect(stored.clientSecretEncrypted).not.toContain(response.body.client_secret as string);
    expect(decryptClientSecret(stored.clientSecretEncrypted ?? "", ENCRYPTION_KEY)).toBe(
      response.body.client_secret,
    );

    const list = await http().get("/api/admin/clients").set(as(adminSession));
    expect(JSON.stringify(list.body)).not.toContain(response.body.client_secret as string);
    expect(JSON.stringify(list.body)).not.toContain("clientSecret");

    const audit = await database.auditLog.findFirst({
      where: { action: "client.created" },
    });
    expect(audit).toMatchObject({ targetId: response.body.client.id });
  });

  it("rejects invalid scopes and redirect URIs", async () => {
    const invalidScope = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody({ allowedScopes: ["openid", "admin"] }));
    expect(invalidScope.status).toBe(400);

    const missingOpenid = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody({ allowedScopes: ["profile"] }));
    expect(missingOpenid.status).toBe(400);

    const insecureRedirect = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody({ redirectUris: ["http://store.example/cb"] }));
    expect(insecureRedirect.status).toBe(400);

    const wildcard = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody({ redirectUris: ["https://*.example/cb"] }));
    expect(wildcard.status).toBe(400);

    await expect(database.oAuthClient.count()).resolves.toBe(0);
  });

  it("updates metadata, scopes, redirect URIs and disabled state", async () => {
    const created = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody());

    const updated = await http()
      .patch(`/api/admin/clients/${created.body.client.id}`)
      .set(as(adminSession))
      .send({
        name: "Renamed Store",
        allowedScopes: ["openid", "profile"],
        redirectUris: ["https://new.example/cb"],
        isActive: false,
      });

    expect(updated.status).toBe(200);
    expect(updated.body.client).toMatchObject({
      name: "Renamed Store",
      allowedScopes: ["openid", "profile"],
      redirectUris: ["https://new.example/cb"],
      isActive: false,
    });

    const audit = await database.auditLog.findFirst({
      where: { action: "client.updated" },
    });
    expect(audit).not.toBeNull();

    const authorize = await http().get("/auth").query({
      client_id: created.body.client.clientId,
      redirect_uri: "https://new.example/cb",
      response_type: "code",
      scope: "openid",
    });
    expect(authorize.status).toBe(400);
  });

  it("rotates secrets and invalidates the previous hash", async () => {
    const created = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody());
    const previousHash = (
      await database.oAuthClient.findUniqueOrThrow({
        where: { id: created.body.client.id },
      })
    ).clientSecretHash;

    const rotated = await http()
      .post(`/api/admin/clients/${created.body.client.id}/secret`)
      .set(as(adminSession));

    expect(rotated.status).toBe(200);
    expect(rotated.body.client_secret).not.toBe(created.body.client_secret);
    expect(rotated.body).not.toHaveProperty("client");

    const stored = await database.oAuthClient.findUniqueOrThrow({
      where: { id: created.body.client.id },
    });
    expect(stored.clientSecretHash).not.toBe(previousHash);
    expect(stored.clientSecretHash).toBe(hashSecret(rotated.body.client_secret as string));

    const audit = await database.auditLog.findFirst({
      where: { action: "client.secret_rotated" },
    });
    expect(audit).not.toBeNull();
  });

  it("does not issue secrets for public clients", async () => {
    const created = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody({ clientType: "public" }));

    expect(created.status).toBe(201);
    expect(created.body.client_secret).toBeNull();

    const rotated = await http()
      .post(`/api/admin/clients/${created.body.client.id}/secret`)
      .set(as(adminSession));

    expect(rotated.status).toBe(400);
    expect(rotated.body).toEqual({ error: "public_client_no_secret" });
  });

  it("archives clients, excludes them by default and revokes provider registration", async () => {
    const created = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody());

    const validAuthorize = await http().get("/auth").query({
      client_id: created.body.client.clientId,
      redirect_uri: "https://store.example/cb",
      response_type: "code",
      scope: "openid",
    });
    expect(validAuthorize.status).toBe(303);

    const archived = await http()
      .delete(`/api/admin/clients/${created.body.client.id}`)
      .set(as(adminSession));
    expect(archived.status).toBe(200);

    const list = await http().get("/api/admin/clients").set(as(adminSession));
    expect(list.body.clients).toEqual([]);

    const withArchived = await http()
      .get("/api/admin/clients?includeArchived=true")
      .set(as(adminSession));
    expect(withArchived.body.clients).toHaveLength(1);
    expect(withArchived.body.clients[0].archivedAt).not.toBeNull();

    const afterArchive = await http().get("/auth").query({
      client_id: created.body.client.clientId,
      redirect_uri: "https://store.example/cb",
      response_type: "code",
      scope: "openid",
    });
    expect(afterArchive.status).toBe(400);

    const audit = await database.auditLog.findFirst({
      where: { action: "client.archived" },
    });
    expect(audit).not.toBeNull();
  });

  it("requires CSRF for mutations", async () => {
    const response = await http()
      .post("/api/admin/clients")
      .set("Cookie", `spark_pass_session=${adminSession.token}`)
      .send(clientBody());

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: "invalid_csrf" });
  });

  it("lists and updates users with admin-only safeguards", async () => {
    const list = await http().get("/api/admin/users?query=normal").set(as(adminSession));
    expect(list.status).toBe(200);
    expect(list.body.users).toHaveLength(1);
    expect(list.body.users[0]).toMatchObject({ username: "normal_test", isAdmin: false });
    const userId = list.body.users[0].id as string;

    const detail = await http().get(`/api/admin/users/${userId}`).set(as(adminSession));
    expect(detail.status).toBe(200);
    expect(detail.body.user.sessions.length).toBeGreaterThanOrEqual(1);

    const promoted = await http()
      .patch(`/api/admin/users/${userId}`)
      .set(as(adminSession))
      .send({ isAdmin: true });
    expect(promoted.status).toBe(200);
    expect(promoted.body.user.isAdmin).toBe(true);

    const adminId = (await database.user.findUniqueOrThrow({ where: { username: "admin_test" } }))
      .id;
    const selfDemote = await http()
      .patch(`/api/admin/users/${adminId}`)
      .set(as(adminSession))
      .send({ isAdmin: false });
    expect(selfDemote.status).toBe(400);
    expect(selfDemote.body).toEqual({ error: "cannot_demote_self" });

    const revoked = await http()
      .post(`/api/admin/users/${userId}/revoke-sessions`)
      .set(as(adminSession));
    expect(revoked.status).toBe(200);

    const audit = await database.auditLog.findFirst({
      where: { action: "admin.user_updated" },
    });
    expect(audit).not.toBeNull();
  });

  it("lists and revokes user authorizations", async () => {
    const created = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody());
    const userId = (await database.user.findUniqueOrThrow({ where: { username: "admin_test" } }))
      .id;

    const consent = await database.oAuthConsent.create({
      data: {
        userId,
        clientId: created.body.client.id,
        scopes: ["openid", "email"],
      },
    });

    const list = await http().get("/api/admin/consents").set(as(adminSession));
    expect(list.status).toBe(200);
    expect(list.body.consents).toHaveLength(1);

    const revoked = await http().delete(`/api/admin/consents/${consent.id}`).set(as(adminSession));
    expect(revoked.status).toBe(200);

    const stored = await database.oAuthConsent.findUniqueOrThrow({ where: { id: consent.id } });
    expect(stored.revokedAt).not.toBeNull();

    const audit = await database.auditLog.findFirst({
      where: { action: "admin.consent_revoked" },
    });
    expect(audit).not.toBeNull();
  });

  it("lists audit and login logs", async () => {
    await database.auditLog.create({
      data: { action: "auth.login_failed", metadata: { reason: "invalid_credentials" } },
    });

    const auditLogs = await http().get("/api/admin/audit-logs?pageSize=10").set(as(adminSession));
    expect(auditLogs.status).toBe(200);
    expect(auditLogs.body.logs.length).toBeGreaterThan(0);
    expect(
      auditLogs.body.logs.some((entry: { action: string }) => entry.action === "admin.api_access"),
    ).toBe(true);

    const loginLogs = await http().get("/api/admin/login-logs").set(as(adminSession));
    expect(loginLogs.status).toBe(200);
    expect(loginLogs.body.logs[0].action).toBe("auth.login_failed");
  });

  it("lists webhook events and details", async () => {
    const event = await database.webhookEvent.create({
      data: {
        provider: "flarum",
        eventType: "user.updated",
        externalEventId: "admin-webhook-1",
        status: "failed",
        payload: { event: "user.updated" },
        error: "delivery failed",
      },
    });

    const list = await http().get("/api/admin/webhook-events?status=failed").set(as(adminSession));
    expect(list.status).toBe(200);
    expect(list.body.events).toHaveLength(1);

    const detail = await http().get(`/api/admin/webhook-events/${event.id}`).set(as(adminSession));
    expect(detail.status).toBe(200);
    expect(detail.body.event.payload).toEqual({ event: "user.updated" });
  });

  it("rotates and retires signing keys", async () => {
    const before = await http().get("/api/admin/signing-keys").set(as(adminSession));
    expect(before.status).toBe(200);
    expect(before.body.keys.length).toBeGreaterThanOrEqual(1);

    const rotated = await http().post("/api/admin/signing-keys/rotate").set(as(adminSession));
    expect(rotated.status).toBe(201);

    const after = await http().get("/api/admin/signing-keys").set(as(adminSession));
    expect(after.body.keys.length).toBeGreaterThanOrEqual(2);

    const oldKey = after.body.keys.find(
      (key: { id: string; isActive: boolean }) => key.id !== rotated.body.key.id && key.isActive,
    );

    if (oldKey) {
      const retired = await http()
        .post(`/api/admin/signing-keys/${oldKey.id}/retire`)
        .set(as(adminSession));
      expect(retired.status).toBe(200);
    }

    const audit = await database.auditLog.findFirst({
      where: { action: "signing_key.rotated" },
    });
    expect(audit).not.toBeNull();
  });

  it("reports system status", async () => {
    const status = await http().get("/api/admin/system/status").set(as(adminSession));

    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({
      status: "ok",
      database: true,
      redis: true,
      issuer: ISSUER,
    });
    expect(status.body.counts.users).toBeGreaterThanOrEqual(2);
  });

  it("never exposes hashes or encrypted secrets in responses", async () => {
    const created = await http()
      .post("/api/admin/clients")
      .set(as(adminSession))
      .send(clientBody());

    const detail = await http()
      .get(`/api/admin/clients/${created.body.client.id}`)
      .set(as(adminSession));

    expect(detail.status).toBe(200);
    expect(JSON.stringify(detail.body)).not.toContain("clientSecret");
    expect(JSON.stringify(detail.body)).not.toContain("client_secret");
  });
});
