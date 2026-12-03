import type { ExternalIdentity, PrismaClient, User } from "@spark-pass/database";

import { isUniqueConstraintError } from "../shared/prisma-errors.js";
import { UserConflictError } from "../users/user.service.js";
import { normalizeFlarumProfile, type FlarumProfile } from "./flarum-profile.js";

const PROVIDER = "flarum" as const;
const MAX_RESOLUTION_ATTEMPTS = 3;

export type IdentityWithUser = ExternalIdentity & { user: User };

export interface ResolveFlarumUserResult {
  user: User;
  created: boolean;
}

interface UserFields {
  username: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  status: FlarumProfile["status"];
}

function userFields(profile: FlarumProfile): UserFields {
  return {
    username: profile.username,
    displayName: profile.displayName,
    email: profile.email,
    emailVerified: profile.emailVerified,
    avatarUrl: profile.avatarUrl,
    status: profile.status,
  };
}

export class ExternalIdentityService {
  constructor(private readonly database: PrismaClient) {}

  async findUserByExternalIdentity(externalId: string): Promise<User | null> {
    const identity = await this.findIdentity(externalId);
    return identity?.user ?? null;
  }

  /**
   * Marks the mapped user as deleted without creating a new account when the
   * mapping is unknown (for example an event for a user Spark Pass never saw).
   */
  async markDeletedByExternalIdentity(externalId: string): Promise<User | null> {
    const identity = await this.findIdentity(externalId);

    if (!identity) {
      return null;
    }

    return this.database.$transaction(async (transaction) => {
      const user = await transaction.user.update({
        where: { id: identity.userId },
        data: { status: "deleted" },
      });

      await transaction.externalIdentity.update({
        where: { id: identity.id },
        data: { syncedAt: new Date() },
      });

      return user;
    });
  }

  /**
   * Resolves a Flarum account to a Spark Pass user.
   *
   * Concurrency strategy: user and mapping are created in one transaction.
   * PostgreSQL's unique constraints `(provider, external_id)` and `users.email`
   * decide the winner; losers roll back and re-read the winning mapping. This
   * keeps concurrent first logins from creating duplicate accounts.
   */
  async resolveFlarumUser(input: unknown): Promise<ResolveFlarumUserResult> {
    const profile = normalizeFlarumProfile(input);

    for (let attempt = 0; attempt < MAX_RESOLUTION_ATTEMPTS; attempt += 1) {
      const existing = await this.findIdentity(profile.externalId);

      if (existing) {
        return { user: await this.refreshProfile(existing, profile), created: false };
      }

      try {
        const user = await this.database.$transaction(async (transaction) => {
          const created = await transaction.user.create({ data: userFields(profile) });

          await transaction.externalIdentity.create({
            data: {
              userId: created.id,
              provider: PROVIDER,
              externalId: profile.externalId,
              externalUsername: profile.username,
              syncedAt: new Date(),
            },
          });

          return created;
        });

        return { user, created: true };
      } catch (error) {
        if (!this.isUnique(error)) {
          throw error;
        }

        // Another request may have won the race for this Flarum identity.
        const raced = await this.findIdentity(profile.externalId);
        if (raced) {
          return { user: await this.refreshProfile(raced, profile), created: false };
        }

        if (isUniqueConstraintError(error, ["email"])) {
          if (!profile.emailVerified) {
            throw new UserConflictError(
              "This email already belongs to a Spark Pass account. Verify it in Flarum before linking.",
              { cause: error },
            );
          }

          const linked = await this.linkVerifiedEmail(profile);
          if (linked) {
            return { user: linked, created: false };
          }
        }

        if (isUniqueConstraintError(error, ["username"])) {
          throw new UserConflictError("This username is already taken.", { cause: error });
        }

        if (this.isUnique(error)) {
          continue;
        }

        throw error;
      }
    }

    throw new UserConflictError("Could not resolve the Flarum account due to concurrent updates.");
  }

  private isUnique(error: unknown): boolean {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === "P2002"
    );
  }

  private async findIdentity(externalId: string): Promise<IdentityWithUser | null> {
    return this.database.externalIdentity.findUnique({
      where: {
        provider_externalId: {
          provider: PROVIDER,
          externalId,
        },
      },
      include: { user: true },
    });
  }

  private async refreshProfile(identity: IdentityWithUser, profile: FlarumProfile): Promise<User> {
    try {
      return await this.database.$transaction(async (transaction) => {
        const user = await transaction.user.update({
          where: { id: identity.userId },
          data: userFields(profile),
        });

        await transaction.externalIdentity.update({
          where: { id: identity.id },
          data: {
            externalUsername: profile.username,
            syncedAt: new Date(),
          },
        });

        return user;
      });
    } catch (error) {
      if (isUniqueConstraintError(error, ["email"])) {
        throw new UserConflictError("This email is already registered.", { cause: error });
      }
      if (isUniqueConstraintError(error, ["username"])) {
        throw new UserConflictError("This username is already taken.", { cause: error });
      }
      throw error;
    }
  }

  private async linkVerifiedEmail(profile: FlarumProfile): Promise<User | null> {
    const existing = await this.database.user.findUnique({ where: { email: profile.email } });

    if (!existing) {
      return null;
    }

    try {
      return await this.database.$transaction(async (transaction) => {
        await transaction.externalIdentity.create({
          data: {
            userId: existing.id,
            provider: PROVIDER,
            externalId: profile.externalId,
            externalUsername: profile.username,
            syncedAt: new Date(),
          },
        });

        return transaction.user.update({
          where: { id: existing.id },
          data: userFields(profile),
        });
      });
    } catch (error) {
      const raced = await this.findIdentity(profile.externalId);
      if (raced) {
        return this.refreshProfile(raced, profile);
      }

      if (isUniqueConstraintError(error, ["email"])) {
        throw new UserConflictError("This email is already registered.", { cause: error });
      }
      if (isUniqueConstraintError(error, ["username"])) {
        throw new UserConflictError("This username is already taken.", { cause: error });
      }
      throw error;
    }
  }
}
