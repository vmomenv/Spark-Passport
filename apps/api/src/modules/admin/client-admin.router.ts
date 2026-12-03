import type { DatabaseClient } from "@spark-pass/database";
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { createLoadSession, createRequireCsrf, requireAuth } from "../auth/auth.middleware.js";
import type { AuditService } from "../auth/audit.service.js";
import type { SessionService } from "../auth/session.service.js";
import type { OidcProviderManager } from "../oidc/manager.js";
import { createRequireAdmin } from "./admin-auth.js";
import {
  ADMIN_ALLOWED_SCOPES,
  ClientAdminService,
  ClientNotFoundError,
  ClientValidationError,
  PublicClientSecretError,
} from "./client-admin.service.js";

const scopeSchema = z.enum(ADMIN_ALLOWED_SCOPES);

function isAllowedRedirectUri(value: string): boolean {
  try {
    const uri = new URL(value);

    if (uri.hash || uri.username || uri.password || uri.hostname.includes("*")) {
      return false;
    }

    if (uri.protocol === "https:") {
      return true;
    }

    return uri.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(uri.hostname);
  } catch {
    return false;
  }
}

const redirectUriSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    isAllowedRedirectUri,
    "Redirect URIs must be absolute HTTPS URLs (HTTP only for localhost).",
  );

const createClientSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullish(),
  clientType: z.enum(["confidential", "public"]).default("confidential"),
  allowedScopes: z.array(scopeSchema).min(1).max(ADMIN_ALLOWED_SCOPES.length),
  redirectUris: z.array(redirectUriSchema).min(1).max(20),
});

const updateClientSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    isActive: z.boolean().optional(),
    allowedScopes: z.array(scopeSchema).min(1).max(ADMIN_ALLOWED_SCOPES.length).optional(),
    redirectUris: z.array(redirectUriSchema).min(1).max(20).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  });

export interface ClientAdminRouterDependencies {
  database: DatabaseClient;
  encryptionKey: string;
  manager: OidcProviderManager;
  sessions: SessionService;
  audit: AuditService;
  secureCookies: boolean;
}

function field(request: Request, name: string): string {
  const value = request.params[name];
  return typeof value === "string" ? value : "";
}

function handleError(error: unknown, response: Response): boolean {
  if (error instanceof z.ZodError) {
    response.status(400).json({ error: "invalid_request" });
    return true;
  }

  if (error instanceof ClientNotFoundError) {
    response.status(404).json({ error: "client_not_found" });
    return true;
  }

  if (error instanceof ClientValidationError) {
    response.status(400).json({ error: "invalid_request", message: error.message });
    return true;
  }

  if (error instanceof PublicClientSecretError) {
    response.status(400).json({ error: "public_client_no_secret" });
    return true;
  }

  return false;
}

export function createClientAdminRouter(dependencies: ClientAdminRouterDependencies): Router {
  const { sessions, audit, secureCookies } = dependencies;
  const service = new ClientAdminService(
    dependencies.database,
    dependencies.encryptionKey,
    dependencies.manager,
    audit,
  );
  const router: Router = Router();
  const requireCsrf = createRequireCsrf(sessions);

  router.use(createLoadSession(sessions, secureCookies));
  router.use(requireAuth, createRequireAdmin(audit));

  router.get("/clients", async (request, response) => {
    const includeArchived = request.query.includeArchived === "true";
    response.json({ clients: await service.list(includeArchived) });
  });

  router.get("/clients/:id", async (request, response) => {
    try {
      response.json({ client: await service.get(field(request, "id")) });
    } catch (error) {
      if (!handleError(error, response)) throw error;
    }
  });

  router.post("/clients", requireCsrf, async (request, response) => {
    const parsed = createClientSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({ error: "invalid_request" });
      return;
    }

    try {
      const result = await service.create(parsed.data, request.auth?.user.id ?? "");
      response.status(201).json({
        client: result.client,
        client_secret: result.clientSecret,
      });
    } catch (error) {
      if (!handleError(error, response)) throw error;
    }
  });

  router.patch("/clients/:id", requireCsrf, async (request, response) => {
    const parsed = updateClientSchema.safeParse(request.body);

    if (!parsed.success) {
      response.status(400).json({ error: "invalid_request" });
      return;
    }

    try {
      const client = await service.update(
        field(request, "id"),
        parsed.data,
        request.auth?.user.id ?? "",
      );
      response.json({ client });
    } catch (error) {
      if (!handleError(error, response)) throw error;
    }
  });

  router.post("/clients/:id/secret", requireCsrf, async (request, response) => {
    try {
      const secret = await service.rotateSecret(field(request, "id"), request.auth?.user.id ?? "");
      response.json({ client_secret: secret });
    } catch (error) {
      if (!handleError(error, response)) throw error;
    }
  });

  router.delete("/clients/:id", requireCsrf, async (request, response) => {
    try {
      await service.archive(field(request, "id"), request.auth?.user.id ?? "");
      response.json({ status: "archived" });
    } catch (error) {
      if (!handleError(error, response)) throw error;
    }
  });

  return router;
}
