import { createHash, createHmac } from "node:crypto";

import { Redis } from "ioredis";
import { createDatabaseClient, type DatabaseClient } from "@spark-pass/database";
import { createLocalJWKSet, jwtVerify } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../../app.js";
import { SessionService } from "../auth/session.service.js";
import { createOidcProvider } from "./provider.js";
import { encryptClientSecret } from "./secret-crypto.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const testRedisUrl = process.env.TEST_REDIS_URL;
const describeIntegration = testDatabaseUrl && testRedisUrl ? describe : describe.skip;

const ISSUER = "http://localhost:3000";
const ENCRYPTION_KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const CLIENT_ID = "spark-store";
const CLIENT_SECRET = "confidential-secret-123";
const REDIRECT_URI = "http://client.example/cb";
const PUBLIC_CLIENT_ID = "spark-public";
const PUBLIC_REDIRECT_URI = "http://public.example/cb";

class CookieJar {
  private readonly cookies = new Map<string, string>();

  capture(response: request.Response): void {
    const header = response.headers["set-cookie"] as unknown;

    if (!Array.isArray(header)) {
      return;
    }

    for (const cookie of header) {
      if (typeof cookie !== "string") continue;
      const [pair] = cookie.split(";");
      const separator = pair?.indexOf("=") ?? -1;
      if (!pair || separator <= 0) continue;
      this.cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
  }

  set(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  header(): string {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

function pkcePair(verifier: string): { verifier: string; challenge: string } {
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
  };
}

function locationOf(response: request.Response): string {
  return String(response.headers.location ?? "");
}

describeIntegration("OpenID Connect provider", () => {
  let database: DatabaseClient;
  let redis: Redis;
  let app: ReturnType<typeof createApp>;
  let sessions: SessionService;
  let user: { id: string };

  function http() {
    const host = "localhost:3000";
    return {
      get: (path: string) => request(app).get(path).set("Host", host),
      post: (path: string) => request(app).post(path).set("Host", host),
      delete: (path: string) => request(app).delete(path).set("Host", host),
    };
  }

  beforeAll(async () => {
    database = createDatabaseClient({
      datasources: { db: { url: testDatabaseUrl } },
    });
    redis = new Redis(testRedisUrl);
    sessions = new SessionService(database);

    await database.oAuthClient.deleteMany({});
    await database.oAuthClient.create({
      data: {
        clientId: CLIENT_ID,
        name: "Spark Store",
        clientType: "confidential",
        clientSecretHash: createHash("sha256").update(CLIENT_SECRET).digest("hex"),
        clientSecretEncrypted: encryptClientSecret(CLIENT_SECRET, ENCRYPTION_KEY),
        allowedScopes: ["openid", "profile", "email", "offline_access"],
        redirectUris: { create: [{ uri: REDIRECT_URI }] },
      },
    });
    await database.oAuthClient.create({
      data: {
        clientId: PUBLIC_CLIENT_ID,
        name: "Spark Public Demo",
        clientType: "public",
        allowedScopes: ["openid", "profile", "email", "offline_access"],
        redirectUris: { create: [{ uri: PUBLIC_REDIRECT_URI }] },
      },
    });
    await database.oAuthClient.create({
      data: {
        clientId: "spark-disabled",
        name: "Disabled App",
        clientType: "confidential",
        clientSecretHash: createHash("sha256").update("disabled-secret").digest("hex"),
        clientSecretEncrypted: encryptClientSecret("disabled-secret", ENCRYPTION_KEY),
        allowedScopes: ["openid"],
        isActive: false,
        redirectUris: { create: [{ uri: "http://disabled.example/cb" }] },
      },
    });

    const provider = await createOidcProvider({
      database,
      issuer: ISSUER,
      sessionSecret: "session-secret-0123456789abcdef0123456789abcdef",
      clientSecretEncryptionKey: ENCRYPTION_KEY,
      secureCookies: false,
      trustProxy: true,
    });

    app = createApp({
      database,
      redis,
      bridgeUrl: "http://127.0.0.1:1",
      bridgeSecret: "bridge-secret-0123456789abcdef0123456789abcdef",
      webhookSecret: "webhook-secret-0123456789abcdef0123456789abcdef",
      secureCookies: false,
      trustProxy: true,
      oidcProvider: provider,
    });
  });

  beforeEach(async () => {
    await database.$executeRawUnsafe(
      'TRUNCATE TABLE "oidc_payloads", "login_sessions", "audit_logs", "webhook_events", "users" CASCADE',
    );
    user = await database.user.create({
      data: {
        username: "alice",
        displayName: "Alice",
        email: "alice@example.com",
        emailVerified: true,
        avatarUrl: "https://bbs.spark-app.example/avatar/alice.png",
      },
    });
    await database.externalIdentity.create({
      data: {
        userId: user.id,
        provider: "flarum",
        externalId: "1024",
        externalUsername: "alice",
      },
    });
  });

  afterAll(async () => {
    await redis.quit();
    await database.$disconnect();
  });

  async function newClient() {
    const jar = new CookieJar();
    const created = await sessions.create(user.id, "oidc-test");
    jar.set("spark_pass_session", created.token);
    jar.set("spark_pass_csrf", created.csrfToken);

    return { jar, csrfToken: created.csrfToken };
  }

  function authorizationParams(overrides: Record<string, string> = {}) {
    const pkce = pkcePair("verifier-0123456789abcdefghijklmnopqrstuvwxyz");
    return {
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: "code",
      scope: "openid profile email offline_access",
      prompt: "consent",
      state: "state-123",
      nonce: "nonce-123",
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
      ...overrides,
      __verifier: pkce.verifier,
    };
  }

  async function follow(response: request.Response, jar: CookieJar): Promise<request.Response> {
    let current = response;

    for (let hop = 0; hop < 5; hop += 1) {
      jar.capture(current);
      const location = locationOf(current);

      if (
        current.status < 300 ||
        current.status >= 400 ||
        !location ||
        location.startsWith("http://client.example") ||
        location.startsWith("http://public.example")
      ) {
        return current;
      }

      const target = new URL(location, ISSUER);
      current = await http().get(`${target.pathname}${target.search}`).set("Cookie", jar.header());
    }

    return current;
  }

  async function authorizeAndGetCode(jar: CookieJar, overrides: Record<string, string> = {}) {
    const params = authorizationParams(overrides);
    const { __verifier: verifier, ...query } = params;
    let response = await http().get("/auth").query(query).set("Cookie", jar.header());
    jar.capture(response);

    if (response.status === 303 && locationOf(response).startsWith("/interaction/")) {
      const uid = locationOf(response).split("/").pop();
      response = await http()
        .post(`/interaction/${uid}/complete`)
        .set("Cookie", jar.header())
        .set("X-CSRF-Token", jar.header().match(/spark_pass_csrf=([^;]+)/)?.[1] ?? "")
        .send({});
      response = await follow(response, jar);
    }

    return { response, verifier };
  }

  async function tokenRequest(form: Record<string, string>) {
    return http().post("/token").type("form").auth(CLIENT_ID, CLIENT_SECRET).send(form);
  }

  it("uses https endpoints in discovery behind a trusted reverse proxy", async () => {
    const discovery = await request(app)
      .get("/.well-known/openid-configuration")
      .set("Host", "localhost:3000")
      .set("X-Forwarded-Proto", "https");
    expect(discovery.status).toBe(200);
    expect(discovery.body.authorization_endpoint).toBe("https://localhost:3000/auth");
    expect(discovery.body.token_endpoint).toBe("https://localhost:3000/token");
    expect(discovery.body.jwks_uri).toBe("https://localhost:3000/jwks");
  });

  it("serves discovery metadata and JWKS", async () => {
    const discovery = await http().get("/.well-known/openid-configuration");
    expect(discovery.status).toBe(200);
    expect(discovery.body).toMatchObject({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/auth`,
      token_endpoint: `${ISSUER}/token`,
      userinfo_endpoint: `${ISSUER}/userinfo`,
      revocation_endpoint: `${ISSUER}/revoke`,
      introspection_endpoint: `${ISSUER}/introspect`,
      end_session_endpoint: `${ISSUER}/session/end`,
      code_challenge_methods_supported: ["S256"],
    });

    const jwks = await http().get("/jwks");
    expect(jwks.status).toBe(200);
    expect(jwks.body.keys.length).toBeGreaterThan(0);
    expect(jwks.body.keys[0]).toMatchObject({ alg: "RS256", use: "sig" });
  });

  it("completes Authorization Code + PKCE and verifies ID Token and UserInfo", async () => {
    const { jar } = await newClient();
    const { response: redirected, verifier } = await authorizeAndGetCode(jar);

    expect(redirected.status).toBe(303);
    const location = locationOf(redirected);
    expect(location.startsWith(REDIRECT_URI)).toBe(true);
    const code = new URL(location).searchParams.get("code");
    expect(code).toBeTruthy();

    const tokens = await tokenRequest({
      grant_type: "authorization_code",
      code: code ?? "",
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });

    expect(tokens.status).toBe(200);
    expect(tokens.body.token_type).toBe("Bearer");
    expect(tokens.body.access_token).toBeTruthy();
    expect(tokens.body.id_token).toBeTruthy();
    expect(tokens.body.refresh_token).toBeTruthy();
    expect(tokens.body.expires_in).toBe(900);

    const jwks = await http().get("/jwks");
    const keySet = createLocalJWKSet(jwks.body);
    const verified = await jwtVerify(tokens.body.id_token as string, keySet, {
      issuer: ISSUER,
      audience: CLIENT_ID,
    });

    expect(verified.payload).toMatchObject({
      sub: user.id,
      nonce: "nonce-123",
      aud: CLIENT_ID,
    });

    const userinfo = await http()
      .get("/userinfo")
      .set("Authorization", `Bearer ${tokens.body.access_token as string}`);

    expect(userinfo.status).toBe(200);
    expect(userinfo.body).toMatchObject({
      sub: user.id,
      preferred_username: "alice",
      email: "alice@example.com",
      email_verified: true,
      picture: "https://bbs.spark-app.example/avatar/alice.png",
    });
  });

  it("consumes authorization codes exactly once", async () => {
    const { jar } = await newClient();
    const { response: redirected, verifier } = await authorizeAndGetCode(jar);
    const code = new URL(locationOf(redirected)).searchParams.get("code") ?? "";

    const first = await tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    expect(first.status).toBe(200);

    const second = await tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    expect(second.status).toBe(400);
    expect(second.body.error).toBe("invalid_grant");
  });

  it("rejects an expired authorization code", async () => {
    const { jar } = await newClient();
    const { response: redirected, verifier } = await authorizeAndGetCode(jar);
    const code = new URL(locationOf(redirected)).searchParams.get("code") ?? "";

    await database.oidcPayload.updateMany({
      where: { model: "AuthorizationCode" },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const tokens = await tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });

    expect(tokens.status).toBe(400);
    expect(tokens.body.error).toBe("invalid_grant");
  });

  it("rejects a wrong PKCE verifier", async () => {
    const { jar } = await newClient();
    const { response: redirected } = await authorizeAndGetCode(jar);
    const code = new URL(locationOf(redirected)).searchParams.get("code");

    const tokens = await tokenRequest({
      grant_type: "authorization_code",
      code: code ?? "",
      redirect_uri: REDIRECT_URI,
      code_verifier: "wrong-verifier-0123456789abcdefghijklmnopqrstuvwxyz",
    });

    expect(tokens.status).toBe(400);
    expect(tokens.body.error).toBe("invalid_grant");
  });

  it("rejects an unregistered redirect URI", async () => {
    const { jar } = await newClient();
    const { __verifier: _ignored, ...query } = authorizationParams({
      redirect_uri: "http://evil.example/cb",
    });
    const response = await http().get("/auth").query(query).set("Cookie", jar.header());

    expect(response.status).toBe(400);
    expect(locationOf(response)).not.toContain("code=");
  });

  it("rejects a disabled client", async () => {
    const response = await http().get("/auth").query({
      client_id: "spark-disabled",
      redirect_uri: "http://disabled.example/cb",
      response_type: "code",
      scope: "openid",
    });

    expect(response.status).toBe(400);
  });

  it("rotates refresh tokens and detects reuse", async () => {
    const { jar } = await newClient();
    const { response: redirected, verifier } = await authorizeAndGetCode(jar);
    const code = new URL(locationOf(redirected)).searchParams.get("code");
    const tokens = await tokenRequest({
      grant_type: "authorization_code",
      code: code ?? "",
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });

    const rotated = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: tokens.body.refresh_token as string,
    });

    expect(rotated.status).toBe(200);
    expect(rotated.body.refresh_token).toBeTruthy();
    expect(rotated.body.refresh_token).not.toBe(tokens.body.refresh_token);

    const reuse = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: tokens.body.refresh_token as string,
    });

    expect(reuse.status).toBe(400);
    expect(reuse.body.error).toBe("invalid_grant");

    const chainRevoked = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: rotated.body.refresh_token as string,
    });

    expect(chainRevoked.status).toBe(400);
  });

  it("supports introspection and revocation", async () => {
    const { jar } = await newClient();
    const { response: redirected, verifier } = await authorizeAndGetCode(jar);
    const code = new URL(locationOf(redirected)).searchParams.get("code");
    const tokens = await tokenRequest({
      grant_type: "authorization_code",
      code: code ?? "",
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    const accessToken = tokens.body.access_token as string;

    const active = await http()
      .post("/introspect")
      .type("form")
      .auth(CLIENT_ID, CLIENT_SECRET)
      .send({ token: accessToken });

    expect(active.status).toBe(200);
    expect(active.body).toMatchObject({ active: true, client_id: CLIENT_ID });

    const revoked = await http()
      .post("/revoke")
      .type("form")
      .auth(CLIENT_ID, CLIENT_SECRET)
      .send({ token: accessToken });

    expect(revoked.status).toBe(200);

    const inactive = await http()
      .post("/introspect")
      .type("form")
      .auth(CLIENT_ID, CLIENT_SECRET)
      .send({ token: accessToken });

    expect(inactive.body).toMatchObject({ active: false });

    const userinfo = await http().get("/userinfo").set("Authorization", `Bearer ${accessToken}`);

    expect(userinfo.status).toBe(401);
  });

  it("returns a JSON redirect target for the authorization UI", async () => {
    const { jar, csrfToken } = await newClient();
    const params = authorizationParams();
    const { __verifier: _ignored, ...query } = params;
    const response = await http().get("/auth").query(query).set("Cookie", jar.header());
    jar.capture(response);
    const uid = locationOf(response).split("/").pop();

    const completed = await http()
      .post(`/interaction/${uid}/complete`)
      .set("Cookie", jar.header())
      .set("X-CSRF-Token", csrfToken)
      .set("X-Spark-Pass-Response", "json");

    expect(completed.status).toBe(200);
    expect(completed.body.redirectTo).toMatch(/\/auth\//);
  });

  it("returns client metadata for the authorization UI", async () => {
    const { jar } = await newClient();
    const params = authorizationParams();
    const { __verifier: _ignored, ...query } = params;
    const response = await http().get("/auth").query(query).set("Cookie", jar.header());
    jar.capture(response);
    expect(response.status).toBe(303);
    const uid = locationOf(response).split("/").pop();

    const details = await http().get(`/interaction/${uid}`).set("Cookie", jar.header());

    expect(details.status).toBe(200);
    expect(details.body).toMatchObject({
      clientId: CLIENT_ID,
      client: { name: "Spark Store" },
      scopes: expect.arrayContaining(["openid", "profile", "email"]),
    });
  });

  it("records consent, lists applications and revokes authorization", async () => {
    const { jar, csrfToken } = await newClient();
    const { response: redirected, verifier } = await authorizeAndGetCode(jar);
    const code = new URL(locationOf(redirected)).searchParams.get("code") ?? "";
    const tokens = await tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });

    const applications = await http().get("/api/me/applications").set("Cookie", jar.header());

    expect(applications.status).toBe(200);
    expect(applications.body.applications).toHaveLength(1);
    expect(applications.body.applications[0]).toMatchObject({
      name: "Spark Store",
      clientId: CLIENT_ID,
    });
    const applicationId = applications.body.applications[0].id as string;

    const revoked = await http()
      .delete(`/api/me/applications/${applicationId}`)
      .set("Cookie", jar.header())
      .set("X-CSRF-Token", csrfToken);

    expect(revoked.status).toBe(200);

    const after = await http().get("/api/me/applications").set("Cookie", jar.header());
    expect(after.body.applications).toEqual([]);

    const userinfo = await http()
      .get("/userinfo")
      .set("Authorization", `Bearer ${tokens.body.access_token as string}`);
    expect(userinfo.status).toBe(401);

    const audit = await database.auditLog.findFirst({
      where: { action: "application.revoked" },
    });
    expect(audit).not.toBeNull();
  });

  it("supports denying an authorization request", async () => {
    const { jar, csrfToken } = await newClient();
    const params = authorizationParams();
    const { __verifier: _ignored, ...query } = params;
    const response = await http().get("/auth").query(query).set("Cookie", jar.header());
    jar.capture(response);
    expect(response.status).toBe(303);
    const uid = locationOf(response).split("/").pop();

    const denied = await http()
      .post(`/interaction/${uid}/deny`)
      .set("Cookie", jar.header())
      .set("X-CSRF-Token", csrfToken)
      .set("X-Spark-Pass-Response", "json");

    expect(denied.status).toBe(200);
    const resume = new URL(denied.body.redirectTo as string);
    expect(resume.pathname).toContain("/auth/");

    const final = await http()
      .get(`${resume.pathname}${resume.search}`)
      .set("Cookie", jar.header());
    expect(locationOf(final)).toContain("error=access_denied");

    const applications = await http().get("/api/me/applications").set("Cookie", jar.header());
    expect(applications.body.applications).toEqual([]);
  });

  it("reuses the OIDC session for a second authorization without interaction", async () => {
    const { jar } = await newClient();
    const first = await authorizeAndGetCode(jar);
    expect(first.response.status).toBe(303);

    const second = await authorizeAndGetCode(jar, { state: "state-456", nonce: "nonce-456" });

    expect(second.response.status).toBe(303);
    expect(locationOf(second.response).startsWith(REDIRECT_URI)).toBe(true);
    expect(new URL(locationOf(second.response)).searchParams.get("code")).toBeTruthy();
  });

  it("revokes OIDC artifacts when the account is suspended by a webhook", async () => {
    const { jar } = await newClient();
    const { response: redirected, verifier } = await authorizeAndGetCode(jar);
    const code = new URL(locationOf(redirected)).searchParams.get("code") ?? "";
    const tokens = await tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    const accessToken = tokens.body.access_token as string;

    const body = JSON.stringify({
      event: "user.suspended",
      event_id: "event-oidc-suspend-1",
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
    const signature = createHmac("sha256", "webhook-secret-0123456789abcdef0123456789abcdef")
      .update(`${timestamp}.${body}`)
      .digest("hex");

    const webhook = await http()
      .post("/internal/webhooks/flarum")
      .set("Content-Type", "application/json")
      .set("X-Spark-Pass-Event", "user.suspended")
      .set("X-Spark-Pass-Request-Id", "event-oidc-suspend-1")
      .set("X-Spark-Pass-Timestamp", timestamp)
      .set("X-Spark-Pass-Signature", signature)
      .send(body);

    expect(webhook.status).toBe(202);

    const userinfo = await request(app)
      .get("/userinfo")
      .set("Host", "localhost:3000")
      .set("Authorization", `Bearer ${accessToken}`);

    expect(userinfo.status).toBe(401);
    const remaining = await database.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM "oidc_payloads"
      WHERE "payload"->>'accountId' = ${user.id}
    `;
    expect(Number(remaining[0]?.count ?? 0)).toBe(0);
  });

  it("supports a public client with PKCE and client authentication none", async () => {
    const { jar } = await newClient();
    const pkce = pkcePair("public-verifier-0123456789abcdefghijklmnopqrstuvwxyz");
    const params = authorizationParams({
      client_id: PUBLIC_CLIENT_ID,
      redirect_uri: PUBLIC_REDIRECT_URI,
      code_challenge: pkce.challenge,
    });
    const { __verifier: _ignored, ...query } = params;

    let response = await http().get("/auth").query(query).set("Cookie", jar.header());
    jar.capture(response);

    if (response.status === 303 && locationOf(response).startsWith("/interaction/")) {
      const uid = locationOf(response).split("/").pop();
      response = await http()
        .post(`/interaction/${uid}/complete`)
        .set("Cookie", jar.header())
        .set("X-CSRF-Token", jar.header().match(/spark_pass_csrf=([^;]+)/)?.[1] ?? "")
        .send({});
      response = await follow(response, jar);
    }

    expect(response.status).toBe(303);
    const code = new URL(locationOf(response)).searchParams.get("code");

    const tokens = await http()
      .post("/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code: code ?? "",
        redirect_uri: PUBLIC_REDIRECT_URI,
        client_id: PUBLIC_CLIENT_ID,
        code_verifier: pkce.verifier,
      });

    expect(tokens.status).toBe(200);
    expect(tokens.body.access_token).toBeTruthy();
  });
});
