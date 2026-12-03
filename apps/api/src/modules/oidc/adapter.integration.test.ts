import { createDatabaseClient, type DatabaseClient } from "@spark-pass/database";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createPostgresOidcAdapter } from "./adapter.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeIntegration = testDatabaseUrl ? describe : describe.skip;

describeIntegration("PostgresOidcAdapter", () => {
  let database: DatabaseClient;

  beforeAll(() => {
    database = createDatabaseClient({
      datasources: { db: { url: testDatabaseUrl } },
    });
  });

  beforeEach(async () => {
    await database.$executeRawUnsafe('TRUNCATE TABLE "oidc_payloads" CASCADE');
  });

  afterAll(async () => {
    await database.$disconnect();
  });

  const adapterFor = (model: string) => createPostgresOidcAdapter(database)(model);

  it("stores and finds payloads per model", async () => {
    const adapter = adapterFor("AccessToken");
    await adapter.upsert("token-1", {
      jti: "token-1",
      kind: "AccessToken",
      clientId: "spark-store",
      accountId: "user-1",
      grantId: "grant-1",
      scope: "openid",
    });

    await expect(adapter.find("token-1")).resolves.toMatchObject({
      jti: "token-1",
      clientId: "spark-store",
    });
    await expect(adapterFor("RefreshToken").find("token-1")).resolves.toBeUndefined();
  });

  it("does not return expired payloads and removes them", async () => {
    const adapter = adapterFor("AuthorizationCode");
    await adapter.upsert("code-1", { kind: "AuthorizationCode" }, 1);

    await database.oidcPayload.updateMany({
      where: { id: "AuthorizationCode:code-1" },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await expect(adapter.find("code-1")).resolves.toBeUndefined();
    await expect(
      database.oidcPayload.findUnique({ where: { id: "AuthorizationCode:code-1" } }),
    ).resolves.toBeNull();
  });

  it("consumes a payload exactly once", async () => {
    const adapter = adapterFor("AuthorizationCode");
    await adapter.upsert("code-2", { jti: "code-2", kind: "AuthorizationCode" });

    await adapter.consume("code-2");
    const consumed = await adapter.find("code-2");
    expect(consumed?.consumed).toEqual(expect.any(Number));
    await expect(adapter.consume("code-2")).rejects.toThrow(/already been consumed/);
  });

  it("finds sessions by uid and device codes by user code", async () => {
    const sessions = adapterFor("Session");
    await sessions.upsert("session-1", { kind: "Session", uid: "uid-1", accountId: "user-1" });
    await expect(sessions.findByUid("uid-1")).resolves.toMatchObject({ uid: "uid-1" });

    const device = adapterFor("DeviceCode");
    await device.upsert("device-1", { kind: "DeviceCode", userCode: "ABCD-EFGH" });
    await expect(device.findByUserCode("ABCD-EFGH")).resolves.toMatchObject({
      userCode: "ABCD-EFGH",
    });
  });

  it("destroys payloads and revokes whole grants", async () => {
    const adapter = adapterFor("AccessToken");
    await adapter.upsert("access-1", { kind: "AccessToken", grantId: "grant-9" });
    await adapter.upsert("access-2", { kind: "AccessToken", grantId: "grant-9" });
    await adapter.upsert("access-3", { kind: "AccessToken", grantId: "other-grant" });

    await adapter.destroy("access-1");
    await expect(adapter.find("access-1")).resolves.toBeUndefined();

    await adapter.revokeByGrantId("grant-9");
    await expect(adapter.find("access-2")).resolves.toBeUndefined();
    await expect(adapter.find("access-3")).resolves.toMatchObject({ kind: "AccessToken" });
  });

  it("rejects duplicate replay detection entries", async () => {
    const adapter = adapterFor("ReplayDetection");
    await adapter.upsert("replay-1", { kind: "ReplayDetection" });

    await expect(adapter.upsert("replay-1", { kind: "ReplayDetection" })).rejects.toThrow(
      /Replay detected/,
    );
  });

  it("allows a new replay entry after the old one expires", async () => {
    const adapter = adapterFor("ReplayDetection");
    await adapter.upsert("replay-2", { kind: "ReplayDetection" }, 1);
    await database.oidcPayload.update({
      where: { id: "ReplayDetection:replay-2" },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await expect(adapter.upsert("replay-2", { kind: "ReplayDetection" })).resolves.toBeUndefined();
  });
});
