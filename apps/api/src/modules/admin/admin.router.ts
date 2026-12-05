import type { DatabaseClient, Prisma } from "@spark-pass/database";
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import type { AuditService } from "../auth/audit.service.js";
import type { SessionService } from "../auth/session.service.js";
import type { RedisClient } from "../../lib/redis.js";
import { createSigningKey } from "../oidc/keys.js";
import type { OidcProviderManager } from "../oidc/manager.js";
import {
  revokeOidcArtifactsForAccount,
  revokeOidcArtifactsForAccountAndClient,
} from "../oidc/revoke.js";
import { createAdminGuard } from "./admin-guard.js";

export interface AdminRouterDependencies {
  database: DatabaseClient;
  redis: RedisClient;
  sessions: SessionService;
  audit: AuditService;
  manager: OidcProviderManager;
  secureCookies: boolean;
}

const updateUserSchema = z.object({
  isAdmin: z.boolean(),
});

function pagination(query: Record<string, unknown>): { skip: number; take: number; page: number } {
  const page = Math.max(1, Number(query.page) || 1);
  const take = Math.min(100, Math.max(1, Number(query.pageSize) || 20));

  return { skip: (page - 1) * take, take, page };
}

function stringQuery(query: Record<string, unknown>, name: string): string {
  const value = query[name];
  return typeof value === "string" ? value.trim() : "";
}

export function createAdminRouter(dependencies: AdminRouterDependencies): Router {
  const { database, redis, manager, audit } = dependencies;
  const router: Router = Router();

  router.use(...createAdminGuard(dependencies));

  // --- Users -----------------------------------------------------------------
  router.get("/users", async (request, response) => {
    const { skip, take, page } = pagination(request.query);
    const search = stringQuery(request.query, "query");
    const status = stringQuery(request.query, "status");

    const where: Prisma.UserWhereInput = {
      ...(search
        ? {
            OR: [
              { username: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
              { displayName: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(status === "active" || status === "suspended" || status === "deleted" ? { status } : {}),
    };

    const [users, total] = await Promise.all([
      database.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take,
        select: {
          id: true,
          username: true,
          displayName: true,
          email: true,
          emailVerified: true,
          avatarUrl: true,
          isAdmin: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { sessions: true, consents: true } },
          externalIdentities: {
            select: { provider: true, externalId: true, syncedAt: true },
          },
        },
      }),
      database.user.count({ where }),
    ]);

    response.json({ users, total, page, pageSize: take });
  });

  router.get("/users/:id", async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";

    const user = await database.user.findUnique({
      where: { id },
      select: {
        id: true,
        username: true,
        displayName: true,
        email: true,
        emailVerified: true,
        avatarUrl: true,
        isAdmin: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        externalIdentities: true,
        sessions: {
          orderBy: { lastSeenAt: "desc" },
          select: {
            id: true,
            userAgent: true,
            createdAt: true,
            lastSeenAt: true,
            idleExpiresAt: true,
            absoluteExpiresAt: true,
            revokedAt: true,
            revokeReason: true,
          },
        },
        consents: {
          orderBy: { grantedAt: "desc" },
          include: {
            client: { select: { id: true, clientId: true, name: true, isActive: true } },
          },
        },
      },
    });

    if (!user) {
      response.status(404).json({ error: "user_not_found" });
      return;
    }

    response.json({ user });
  });

  router.patch("/users/:id", async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";
    const parsed = updateUserSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({ error: "invalid_request" });
      return;
    }

    if (id === request.auth!.user.id && parsed.data.isAdmin === false) {
      response.status(400).json({ error: "cannot_demote_self" });
      return;
    }

    const existing = await database.user.findUnique({ where: { id }, select: { id: true } });

    if (!existing) {
      response.status(404).json({ error: "user_not_found" });
      return;
    }

    const user = await database.user.update({
      where: { id },
      data: { isAdmin: parsed.data.isAdmin },
      select: { id: true, username: true, isAdmin: true },
    });

    await audit.record({
      action: "admin.user_updated",
      actorUserId: request.auth!.user.id,
      targetType: "user",
      targetId: user.id,
      metadata: { isAdmin: user.isAdmin },
    });

    response.json({ user });
  });

  router.post("/users/:id/revoke-sessions", async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";
    const user = await database.user.findUnique({ where: { id }, select: { id: true } });

    if (!user) {
      response.status(404).json({ error: "user_not_found" });
      return;
    }

    const count = await dependencies.sessions.revokeAll(user.id, "admin_revoked");
    await revokeOidcArtifactsForAccount(database, user.id);

    await audit.record({
      action: "admin.user_sessions_revoked",
      actorUserId: request.auth!.user.id,
      targetType: "user",
      targetId: user.id,
      metadata: { count },
    });

    response.json({ status: "revoked", count });
  });

  // --- User authorizations ---------------------------------------------------
  router.get("/consents", async (request, response) => {
    const { skip, take, page } = pagination(request.query);
    const userId = stringQuery(request.query, "userId");
    const clientId = stringQuery(request.query, "clientId");
    const includeRevoked = request.query.includeRevoked === "true";

    const where: Prisma.OAuthConsentWhereInput = {
      ...(userId ? { userId } : {}),
      ...(clientId ? { client: { is: { clientId } } } : {}),
      ...(includeRevoked ? {} : { revokedAt: null }),
    };

    const [consents, total] = await Promise.all([
      database.oAuthConsent.findMany({
        where,
        orderBy: { grantedAt: "desc" },
        skip,
        take,
        include: {
          user: { select: { id: true, username: true, email: true } },
          client: { select: { id: true, clientId: true, name: true, isActive: true } },
        },
      }),
      database.oAuthConsent.count({ where }),
    ]);

    response.json({ consents, total, page, pageSize: take });
  });

  router.delete("/consents/:id", async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";
    const consent = await database.oAuthConsent.findUnique({
      where: { id },
      include: { client: { select: { clientId: true, name: true } } },
    });

    if (!consent) {
      response.status(404).json({ error: "consent_not_found" });
      return;
    }

    await database.oAuthConsent.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    await revokeOidcArtifactsForAccountAndClient(database, consent.userId, consent.client.clientId);

    await audit.record({
      action: "admin.consent_revoked",
      actorUserId: request.auth!.user.id,
      targetType: "oauth_client",
      targetId: consent.clientId,
      metadata: { userId: consent.userId, clientId: consent.client.clientId },
    });

    response.json({ status: "revoked" });
  });

  // --- Audit / login logs ----------------------------------------------------
  async function listAuditLogs(
    request: Request,
    response: Response,
    loginOnly: boolean,
  ): Promise<void> {
    const { skip, take, page } = pagination(request.query);
    const action = stringQuery(request.query, "action");
    const actorUserId = stringQuery(request.query, "actorUserId");
    const from = stringQuery(request.query, "from");
    const to = stringQuery(request.query, "to");

    const where: Prisma.AuditLogWhereInput = {
      ...(loginOnly
        ? { action: { startsWith: "auth.login" } }
        : action
          ? { action: { contains: action } }
          : {}),
      ...(actorUserId ? { actorUserId } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
    };

    const [logs, total] = await Promise.all([
      database.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take,
        include: { actor: { select: { id: true, username: true } } },
      }),
      database.auditLog.count({ where }),
    ]);

    response.json({ logs, total, page, pageSize: take });
  }

  router.get("/audit-logs", async (request, response) => {
    await listAuditLogs(request, response, false);
  });

  router.get("/login-logs", async (request, response) => {
    await listAuditLogs(request, response, true);
  });

  // --- Webhook logs ----------------------------------------------------------
  router.get("/webhook-events", async (request, response) => {
    const { skip, take, page } = pagination(request.query);
    const status = stringQuery(request.query, "status");
    const eventType = stringQuery(request.query, "eventType");

    const where: Prisma.WebhookEventWhereInput = {
      ...(status === "received" ||
      status === "processed" ||
      status === "failed" ||
      status === "ignored"
        ? { status }
        : {}),
      ...(eventType ? { eventType } : {}),
    };

    const [events, total] = await Promise.all([
      database.webhookEvent.findMany({
        where,
        orderBy: { receivedAt: "desc" },
        skip,
        take,
        select: {
          id: true,
          eventType: true,
          externalEventId: true,
          status: true,
          attempts: true,
          error: true,
          receivedAt: true,
          processedAt: true,
        },
      }),
      database.webhookEvent.count({ where }),
    ]);

    response.json({ events, total, page, pageSize: take });
  });

  router.get("/webhook-events/:id", async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";
    const event = await database.webhookEvent.findUnique({ where: { id } });

    if (!event) {
      response.status(404).json({ error: "webhook_not_found" });
      return;
    }

    response.json({ event });
  });

  // --- Signing keys ----------------------------------------------------------
  router.get("/signing-keys", async (_request, response) => {
    const keys = await database.signingKey.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        kid: true,
        algorithm: true,
        isActive: true,
        createdAt: true,
        expiresAt: true,
        retiredAt: true,
      },
    });

    response.json({ keys });
  });

  router.post("/signing-keys/rotate", async (request, response) => {
    const key = await createSigningKey(database);
    await manager.reload();

    await audit.record({
      action: "signing_key.rotated",
      actorUserId: request.auth!.user.id,
      targetType: "signing_key",
      targetId: key.id,
      metadata: { kid: key.kid },
    });

    response.status(201).json({
      key: {
        id: key.id,
        kid: key.kid,
        algorithm: key.algorithm,
        isActive: key.isActive,
        createdAt: key.createdAt,
      },
    });
  });

  router.post("/signing-keys/:id/retire", async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";
    const key = await database.signingKey.findUnique({ where: { id } });

    if (!key) {
      response.status(404).json({ error: "key_not_found" });
      return;
    }

    const activeCount = await database.signingKey.count({ where: { isActive: true } });

    if (!key.isActive || activeCount <= 1) {
      response.status(400).json({ error: "cannot_retire_key" });
      return;
    }

    await database.signingKey.update({
      where: { id },
      data: { isActive: false, retiredAt: new Date() },
    });
    await manager.reload();

    await audit.record({
      action: "signing_key.retired",
      actorUserId: request.auth!.user.id,
      targetType: "signing_key",
      targetId: id,
      metadata: { kid: key.kid },
    });

    response.json({ status: "retired" });
  });

  // --- System status ---------------------------------------------------------
  router.get("/system/status", async (_request, response) => {
    const databaseOk = await database.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
    const redisOk = await redis
      .ping()
      .then((reply) => reply === "PONG")
      .catch(() => false);

    const [users, activeSessions, clients, consents, failedWebhooks, activeKeys, lastWebhook] =
      await Promise.all([
        database.user.count(),
        database.loginSession.count({ where: { revokedAt: null } }),
        database.oAuthClient.count({ where: { archivedAt: null } }),
        database.oAuthConsent.count({ where: { revokedAt: null } }),
        database.webhookEvent.count({ where: { status: "failed" } }),
        database.signingKey.count({ where: { isActive: true } }),
        database.webhookEvent.findFirst({
          orderBy: { receivedAt: "desc" },
          select: { receivedAt: true, status: true, eventType: true },
        }),
      ]);

    response.json({
      status: databaseOk && redisOk ? "ok" : "degraded",
      database: databaseOk,
      redis: redisOk,
      issuer: manager.provider.issuer,
      version: process.env.npm_package_version ?? "0.1.0",
      node: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      counts: {
        users,
        activeSessions,
        clients,
        activeConsents: consents,
        failedWebhooks,
        activeSigningKeys: activeKeys,
      },
      lastWebhook,
    });
  });

  return router;
}
