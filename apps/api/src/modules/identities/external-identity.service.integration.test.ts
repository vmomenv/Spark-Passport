import { createDatabaseClient, type DatabaseClient } from "@spark-pass/database";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { UserConflictError, UserService } from "../users/user.service.js";
import { ExternalIdentityService } from "./external-identity.service.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeIntegration = testDatabaseUrl ? describe : describe.skip;

interface FlarumProfileOverrides {
  externalId?: string;
  username?: string;
  displayName?: string | null;
  email?: string;
  emailVerified?: boolean;
  avatarUrl?: string | null;
  status?: "active" | "suspended" | "deleted";
}

function flarumProfile(overrides: FlarumProfileOverrides = {}) {
  return {
    externalId: "1024",
    username: "spark_user",
    displayName: "Spark User",
    email: "User@Example.com",
    emailVerified: true,
    avatarUrl: null,
    status: "active" as const,
    ...overrides,
  };
}

describeIntegration("user and external identity persistence", () => {
  let database: DatabaseClient;
  let identities: ExternalIdentityService;
  let users: UserService;

  beforeAll(() => {
    database = createDatabaseClient({
      datasources: { db: { url: testDatabaseUrl } },
    });
    identities = new ExternalIdentityService(database);
    users = new UserService(database);
  });

  beforeEach(async () => {
    await database.$executeRawUnsafe('TRUNCATE TABLE "users" CASCADE');
  });

  afterAll(async () => {
    await database.$disconnect();
  });

  describe("user creation and lookup", () => {
    it("creates a user with a normalized email", async () => {
      const user = await users.createLocalUser({
        username: "local_user",
        email: "Local@Example.COM",
        displayName: "Local User",
        emailVerified: true,
      });

      expect(user.email).toBe("local@example.com");
      expect(user.username).toBe("local_user");
      expect(user.status).toBe("active");
    });

    it("rejects a duplicate email", async () => {
      await users.createLocalUser({
        username: "first",
        email: "same@example.com",
        emailVerified: true,
      });

      await expect(
        users.createLocalUser({
          username: "second",
          email: "SAME@example.com",
          emailVerified: true,
        }),
      ).rejects.toBeInstanceOf(UserConflictError);
    });

    it("finds a user by id and returns null for unknown ids", async () => {
      const created = await users.createLocalUser({
        username: "lookup",
        email: "lookup@example.com",
        emailVerified: true,
      });

      await expect(users.findById(created.id)).resolves.toMatchObject({ id: created.id });
      await expect(users.findById("00000000-0000-0000-0000-000000000000")).resolves.toBeNull();
    });
  });

  describe("flarum identity resolution", () => {
    it("creates a local user and identity mapping on first login", async () => {
      const result = await identities.resolveFlarumUser(flarumProfile());

      expect(result.created).toBe(true);
      expect(result.user.email).toBe("user@example.com");
      expect(result.user.username).toBe("spark_user");
      expect(result.user.displayName).toBe("Spark User");

      const mapping = await identities.findUserByExternalIdentity("1024");
      expect(mapping?.id).toBe(result.user.id);
      await expect(database.user.count()).resolves.toBe(1);
      await expect(database.externalIdentity.count()).resolves.toBe(1);
    });

    it("is idempotent for repeated logins", async () => {
      const first = await identities.resolveFlarumUser(flarumProfile());
      const second = await identities.resolveFlarumUser(flarumProfile());

      expect(second.created).toBe(false);
      expect(second.user.id).toBe(first.user.id);
      await expect(database.user.count()).resolves.toBe(1);
      await expect(database.externalIdentity.count()).resolves.toBe(1);
    });

    it("creates exactly one user under concurrent first logins", async () => {
      const attempts = await Promise.all(
        Array.from({ length: 8 }, () => identities.resolveFlarumUser(flarumProfile())),
      );

      const ids = new Set(attempts.map((attempt) => attempt.user.id));
      expect(ids.size).toBe(1);
      expect(attempts.filter((attempt) => attempt.created)).toHaveLength(1);
      await expect(database.user.count()).resolves.toBe(1);
      await expect(database.externalIdentity.count()).resolves.toBe(1);
    });

    it("refreshes the cached profile from the authoritative source", async () => {
      const first = await identities.resolveFlarumUser(flarumProfile());

      const second = await identities.resolveFlarumUser(
        flarumProfile({
          username: "renamed_user",
          displayName: "Renamed User",
          email: "renamed@example.com",
          emailVerified: false,
          avatarUrl: "https://bbs.spark-app.store/avatar/renamed.png",
          status: "suspended",
        }),
      );

      expect(second.created).toBe(false);
      expect(second.user.id).toBe(first.user.id);
      expect(second.user).toMatchObject({
        username: "renamed_user",
        displayName: "Renamed User",
        email: "renamed@example.com",
        emailVerified: false,
        avatarUrl: "https://bbs.spark-app.store/avatar/renamed.png",
        status: "suspended",
      });

      const mapping = await database.externalIdentity.findUniqueOrThrow({
        where: { provider_externalId: { provider: "flarum", externalId: "1024" } },
      });
      expect(mapping.externalUsername).toBe("renamed_user");
    });

    it("uses a distinct local user for a different Flarum account", async () => {
      const first = await identities.resolveFlarumUser(flarumProfile());
      const second = await identities.resolveFlarumUser(
        flarumProfile({
          externalId: "2048",
          username: "another_user",
          email: "another@example.com",
        }),
      );

      expect(second.user.id).not.toBe(first.user.id);
      await expect(database.user.count()).resolves.toBe(2);
      await expect(database.externalIdentity.count()).resolves.toBe(2);
    });

    it("links a verified Flarum email to an existing local user", async () => {
      const existing = await users.createLocalUser({
        username: "legacy_user",
        email: "user@example.com",
        emailVerified: true,
      });

      const result = await identities.resolveFlarumUser(flarumProfile());

      expect(result.created).toBe(false);
      expect(result.user.id).toBe(existing.id);
      await expect(database.user.count()).resolves.toBe(1);
      await expect(database.externalIdentity.count()).resolves.toBe(1);
    });

    it("refuses to link an unverified email to an existing account", async () => {
      const existing = await users.createLocalUser({
        username: "legacy_user",
        email: "user@example.com",
        emailVerified: true,
      });

      await expect(
        identities.resolveFlarumUser(flarumProfile({ emailVerified: false })),
      ).rejects.toBeInstanceOf(UserConflictError);

      await expect(database.user.count()).resolves.toBe(1);
      await expect(database.externalIdentity.count()).resolves.toBe(0);
      await expect(
        database.externalIdentity.findUnique({
          where: { provider_externalId: { provider: "flarum", externalId: "1024" } },
        }),
      ).resolves.toBeNull();
      await expect(users.findById(existing.id)).resolves.toMatchObject({ id: existing.id });
    });
  });
});
