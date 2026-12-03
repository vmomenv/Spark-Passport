import type { DatabaseClient, User } from "@spark-pass/database";
import { createHash } from "node:crypto";

import { ExternalIdentityService } from "../identities/external-identity.service.js";
import { AuditService } from "./audit.service.js";
import { FlarumBridgeClient, type BridgeAuthResult } from "./flarum-bridge-client.js";
import { LoginRateLimiter } from "./login-rate-limiter.js";
import { SessionService, type CreatedSession } from "./session.service.js";

export class InvalidCredentialsError extends Error {
  constructor() {
    super("Invalid username/email or password.");
    this.name = "InvalidCredentialsError";
  }
}

export class AccountSuspendedError extends Error {
  constructor() {
    super("This account is suspended.");
    this.name = "AccountSuspendedError";
  }
}

export class RateLimitedError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("Too many login attempts.");
    this.name = "RateLimitedError";
  }
}

export interface LoginInput {
  identification: string;
  password: string;
  ip: string;
  userAgent: string | null;
}

export interface LoginResult extends CreatedSession {
  user: User;
}

export class AuthService {
  private readonly identities: ExternalIdentityService;

  constructor(
    private readonly database: DatabaseClient,
    private readonly bridge: FlarumBridgeClient,
    private readonly sessions: SessionService,
    private readonly limiter: LoginRateLimiter,
    private readonly audit: AuditService,
  ) {
    this.identities = new ExternalIdentityService(database);
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const identification = input.identification.trim();
    const normalized = identification.toLowerCase();

    const decision = await this.limiter.check(input.ip, normalized);

    if (!decision.allowed) {
      throw new RateLimitedError(decision.retryAfterSeconds);
    }

    let result: BridgeAuthResult;

    try {
      result = await this.bridge.authenticate(identification, input.password);
    } catch (error) {
      await this.audit.record({
        action: "auth.login_failed",
        metadata: { reason: "flarum_unavailable" },
      });
      throw error;
    }

    if (result.status === "invalid") {
      await this.limiter.recordFailure(input.ip, normalized);
      await this.audit.record({
        action: "auth.login_failed",
        metadata: {
          reason: "invalid_credentials",
          identification: createHash("sha256").update(normalized).digest("hex"),
        },
      });
      throw new InvalidCredentialsError();
    }

    if (result.status === "suspended") {
      await this.blockAccount(identification, normalized, "flarum_suspended");
      throw new AccountSuspendedError();
    }

    const resolved = await this.identities.resolveFlarumUser({
      externalId: result.user.id,
      username: result.user.username,
      email: result.user.email,
      emailVerified: result.user.email_verified,
      avatarUrl: result.user.avatar,
      status: result.user.status,
    });
    const user = resolved.user;

    if (user.status !== "active") {
      await this.blockAccount(identification, normalized, "user_inactive");
      throw new AccountSuspendedError();
    }

    await this.limiter.resetAccount(normalized);

    const created = await this.sessions.create(user.id, input.userAgent);

    await this.audit.record({
      action: "auth.login_succeeded",
      actorUserId: user.id,
      targetType: "user",
      targetId: user.id,
      metadata: { sessionId: created.session.id },
    });

    return { ...created, user };
  }

  private async blockAccount(
    identification: string,
    normalized: string,
    reason: string,
  ): Promise<void> {
    const user = await this.database.user.findFirst({
      where: {
        OR: [{ email: normalized }, { username: identification }],
      },
    });

    if (user) {
      await this.sessions.revokeAll(user.id, reason);
    }

    await this.audit.record({
      action: "auth.login_blocked",
      ...(user ? { actorUserId: user.id, targetType: "user", targetId: user.id } : {}),
      metadata: { reason },
    });
  }
}
