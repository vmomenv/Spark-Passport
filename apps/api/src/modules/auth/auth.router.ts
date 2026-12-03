import { randomBytes } from "node:crypto";

import type { DatabaseClient, LoginSession, User } from "@spark-pass/database";
import { Router } from "express";
import { z } from "zod";

import { UserConflictError } from "../users/user.service.js";
import {
  AccountSuspendedError,
  AuthService,
  InvalidCredentialsError,
  RateLimitedError,
} from "./auth.service.js";
import { AuditService } from "./audit.service.js";
import {
  createLoadSession,
  createRequireCsrf,
  requireAuth,
  requireLoginCsrf,
} from "./auth.middleware.js";
import { clearAuthCookies, csrfCookieOptions, setAuthCookies } from "./cookies.js";
import { FlarumBridgeError } from "./flarum-bridge-client.js";
import { revokeOidcArtifactsForAccountAndClient } from "../oidc/revoke.js";
import { CSRF_COOKIE_NAME, SessionService } from "./session.service.js";

const loginSchema = z.object({
  identification: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(1024),
});

export interface AuthRouterDependencies {
  database: DatabaseClient;
  sessions: SessionService;
  auth: AuthService;
  audit: AuditService;
  secureCookies: boolean;
}

function publicUser(user: User) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    emailVerified: user.emailVerified,
    avatarUrl: user.avatarUrl,
    isAdmin: user.isAdmin,
    status: user.status,
    createdAt: user.createdAt,
  };
}

function publicSession(session: LoginSession, currentSessionId: string) {
  return {
    id: session.id,
    userAgent: session.userAgent,
    current: session.id === currentSessionId,
    createdAt: session.createdAt,
    lastSeenAt: session.lastSeenAt,
    idleExpiresAt: session.idleExpiresAt,
  };
}

export function createAuthRouter(dependencies: AuthRouterDependencies): Router {
  const { database, sessions, auth, audit, secureCookies } = dependencies;
  const requireCsrf = createRequireCsrf(sessions);
  const router: Router = Router();

  router.use(createLoadSession(sessions, secureCookies));

  router.get("/auth/csrf", (_request, response) => {
    const csrfToken = randomBytes(32).toString("base64url");
    response.cookie(CSRF_COOKIE_NAME, csrfToken, csrfCookieOptions(secureCookies));
    response.json({ csrfToken });
  });

  router.post("/auth/login", requireLoginCsrf, async (request, response) => {
    const parsed = loginSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({ error: "invalid_request" });
      return;
    }

    try {
      const result = await auth.login({
        identification: parsed.data.identification,
        password: parsed.data.password,
        ip: request.ip ?? "unknown",
        userAgent: request.get("user-agent") ?? null,
      });

      // Prevent session fixation: a pre-login session is never reused.
      if (request.auth) {
        await sessions.revokeById(request.auth.session.id, "replaced_by_login");
      }

      setAuthCookies(response, {
        token: result.token,
        csrfToken: result.csrfToken,
        secure: secureCookies,
      });

      response.json({
        user: publicUser(result.user),
        csrfToken: result.csrfToken,
      });
    } catch (error) {
      if (error instanceof InvalidCredentialsError) {
        response.status(401).json({
          error: "invalid_credentials",
          message: "Invalid username/email or password.",
        });
        return;
      }

      if (error instanceof AccountSuspendedError) {
        response.status(403).json({ error: "account_suspended" });
        return;
      }

      if (error instanceof RateLimitedError) {
        response.setHeader("Retry-After", String(error.retryAfterSeconds));
        response.status(429).json({ error: "rate_limited" });
        return;
      }

      if (error instanceof UserConflictError) {
        response.status(409).json({ error: "identity_conflict" });
        return;
      }

      if (error instanceof FlarumBridgeError) {
        response.status(502).json({ error: "flarum_unavailable" });
        return;
      }

      throw error;
    }
  });

  router.post("/auth/logout", requireAuth, requireCsrf, async (request, response) => {
    const authContext = request.auth;

    if (!authContext) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    await sessions.revokeById(authContext.session.id, "logout");
    await audit.record({
      action: "auth.logout",
      actorUserId: authContext.user.id,
      targetType: "session",
      targetId: authContext.session.id,
    });
    clearAuthCookies(response, secureCookies);
    response.json({ status: "logged_out" });
  });

  router.get("/auth/session", requireAuth, (request, response) => {
    const authContext = request.auth;

    if (!authContext) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    response.json({ user: publicUser(authContext.user) });
  });

  router.get("/me", requireAuth, (request, response) => {
    const authContext = request.auth;

    if (!authContext) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    response.json({ user: publicUser(authContext.user) });
  });

  router.get("/me/sessions", requireAuth, async (request, response) => {
    const authContext = request.auth;

    if (!authContext) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    const sessionList = await sessions.listForUser(authContext.user.id);

    response.json({
      sessions: sessionList.map((session) => publicSession(session, authContext.session.id)),
    });
  });

  router.delete("/me/sessions/:id", requireAuth, requireCsrf, async (request, response) => {
    const authContext = request.auth;
    const sessionIdParam = request.params.id;
    const sessionId = typeof sessionIdParam === "string" ? sessionIdParam : "";

    if (!authContext) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    if (!sessionId) {
      response.status(400).json({ error: "invalid_request" });
      return;
    }

    const revoked = await sessions.revokeForUser(sessionId, authContext.user.id, "user_requested");

    if (!revoked) {
      response.status(404).json({ error: "session_not_found" });
      return;
    }

    await audit.record({
      action: "session.revoked",
      actorUserId: authContext.user.id,
      targetType: "session",
      targetId: sessionId,
    });

    if (sessionId === authContext.session.id) {
      clearAuthCookies(response, secureCookies);
    }

    response.json({ status: "revoked" });
  });

  router.get("/me/applications", requireAuth, async (request, response) => {
    const authContext = request.auth;

    if (!authContext) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    const consents = await database.oAuthConsent.findMany({
      where: { userId: authContext.user.id, revokedAt: null },
      include: {
        client: {
          select: {
            clientId: true,
            name: true,
            description: true,
            isActive: true,
            archivedAt: true,
          },
        },
      },
      orderBy: { grantedAt: "desc" },
    });

    response.json({
      applications: consents.map((consent) => ({
        id: consent.id,
        clientId: consent.client.clientId,
        name: consent.client.name,
        description: consent.client.description,
        scopes: consent.scopes,
        grantedAt: consent.grantedAt,
        clientActive: consent.client.isActive && consent.client.archivedAt === null,
      })),
    });
  });

  router.delete("/me/applications/:id", requireAuth, requireCsrf, async (request, response) => {
    const authContext = request.auth;
    const applicationIdParam = request.params.id;
    const applicationId = typeof applicationIdParam === "string" ? applicationIdParam : "";

    if (!authContext) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    if (!applicationId) {
      response.status(400).json({ error: "invalid_request" });
      return;
    }

    const consent = await database.oAuthConsent.findFirst({
      where: {
        id: applicationId,
        userId: authContext.user.id,
        revokedAt: null,
      },
      include: { client: { select: { clientId: true } } },
    });

    if (!consent) {
      response.status(404).json({ error: "application_not_found" });
      return;
    }

    await database.oAuthConsent.update({
      where: { id: consent.id },
      data: { revokedAt: new Date() },
    });

    await revokeOidcArtifactsForAccountAndClient(
      database,
      authContext.user.id,
      consent.client.clientId,
    );

    await audit.record({
      action: "application.revoked",
      actorUserId: authContext.user.id,
      targetType: "oauth_client",
      targetId: consent.clientId,
      metadata: { clientId: consent.client.clientId },
    });

    response.json({ status: "revoked" });
  });

  router.post("/me/sessions/revoke-all", requireAuth, requireCsrf, async (request, response) => {
    const authContext = request.auth;

    if (!authContext) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    const count = await sessions.revokeAll(authContext.user.id, "user_requested");

    await audit.record({
      action: "session.revoked_all",
      actorUserId: authContext.user.id,
      targetType: "user",
      targetId: authContext.user.id,
      metadata: { count },
    });

    clearAuthCookies(response, secureCookies);
    response.json({ status: "revoked", count });
  });

  return router;
}
