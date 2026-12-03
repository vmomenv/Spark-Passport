import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import type { DatabaseClient, LoginSession, User } from "@spark-pass/database";
import { SESSION_TTL_SECONDS } from "@spark-pass/shared";

export const SESSION_COOKIE_NAME = "spark_pass_session";
export const CSRF_COOKIE_NAME = "spark_pass_csrf";

export interface CreatedSession {
  token: string;
  csrfToken: string;
  session: LoginSession;
}

export interface AuthenticatedSession {
  session: LoginSession;
  user: User;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function tokensEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export class SessionService {
  constructor(private readonly database: DatabaseClient) {}

  async create(userId: string, userAgent: string | null): Promise<CreatedSession> {
    const token = randomBytes(32).toString("base64url");
    const csrfToken = randomBytes(32).toString("base64url");
    const now = new Date();
    const idleExpiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS.idle * 1000);
    const absoluteExpiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS.absolute * 1000);

    const session = await this.database.loginSession.create({
      data: {
        userId,
        sessionTokenHash: hashToken(token),
        csrfTokenHash: hashToken(csrfToken),
        userAgent: userAgent?.slice(0, 255) ?? null,
        lastSeenAt: now,
        idleExpiresAt,
        absoluteExpiresAt,
      },
    });

    return { token, csrfToken, session };
  }

  async authenticate(token: string): Promise<AuthenticatedSession | null> {
    const session = await this.database.loginSession.findUnique({
      where: { sessionTokenHash: hashToken(token) },
      include: { user: true },
    });

    if (!session) {
      return null;
    }

    const now = new Date();

    if (
      session.revokedAt !== null ||
      session.idleExpiresAt <= now ||
      session.absoluteExpiresAt <= now
    ) {
      if (session.revokedAt === null) {
        await this.revokeById(session.id, "expired");
      }
      return null;
    }

    if (session.user.status !== "active") {
      await this.revokeAll(session.userId, "user_inactive");
      return null;
    }

    if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
      const idleExpiresAt = new Date(
        Math.min(
          now.getTime() + SESSION_TTL_SECONDS.idle * 1000,
          session.absoluteExpiresAt.getTime(),
        ),
      );

      await this.database.loginSession.update({
        where: { id: session.id },
        data: { lastSeenAt: now, idleExpiresAt },
      });
    }

    return { session, user: session.user };
  }

  verifyCsrf(session: LoginSession, provided: string | undefined): boolean {
    if (!provided) {
      return false;
    }

    return tokensEqual(hashToken(provided), session.csrfTokenHash);
  }

  async revokeById(sessionId: string, reason: string): Promise<boolean> {
    const result = await this.database.loginSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });

    return result.count > 0;
  }

  async revokeForUser(sessionId: string, userId: string, reason: string): Promise<boolean> {
    const result = await this.database.loginSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });

    return result.count > 0;
  }

  async revokeAll(userId: string, reason: string, exceptSessionId?: string): Promise<number> {
    const result = await this.database.loginSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revokeReason: reason },
    });

    return result.count;
  }

  async listForUser(userId: string): Promise<LoginSession[]> {
    const now = new Date();

    return this.database.loginSession.findMany({
      where: {
        userId,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
      },
      orderBy: { lastSeenAt: "desc" },
    });
  }
}
