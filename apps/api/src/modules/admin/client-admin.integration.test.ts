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
