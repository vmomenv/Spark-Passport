import type { DatabaseClient } from "@spark-pass/database";
import { Router, type Request, type Response } from "express";
import type Provider from "oidc-provider";
import type { InteractionResults } from "oidc-provider";

import { createLoadSession, createRequireCsrf, requireAuth } from "../auth/auth.middleware.js";
import { SessionService } from "../auth/session.service.js";

export interface InteractionRouterDependencies {
  database: DatabaseClient;
  getProvider: () => Provider;
  sessions: SessionService;
  secureCookies: boolean;
}

function stringParam(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function wantsJson(request: { get(name: string): string | undefined }): boolean {
  return request.get("X-Spark-Pass-Response") === "json";
}

export function createInteractionRouter(dependencies: InteractionRouterDependencies): Router {
  const { database, getProvider, sessions, secureCookies } = dependencies;
  const router: Router = Router();

  router.use(createLoadSession(sessions, secureCookies));

  async function finish(
    request: Request,
    response: Response,
    result: InteractionResults,
  ): Promise<void> {
    const redirectTo = await getProvider().interactionResult(request, response, result, {
      mergeWithLastSubmission: true,
    });

    if (wantsJson(request)) {
      response.json({ redirectTo });
      return;
    }

    response.redirect(303, redirectTo);
  }

  router.get("/:uid", async (request, response) => {
    try {
      const details = await getProvider().interactionDetails(request, response);
      const clientId = stringParam(details.params.client_id);
      const scope = stringParam(details.params.scope);

      const client = clientId
        ? await database.oAuthClient.findUnique({
            where: { clientId },
            select: { name: true, description: true },
          })
        : null;

      response.json({
        uid: details.uid,
        clientId,
        client: client ? { name: client.name, description: client.description } : null,
        scopes: scope.split(" ").filter(Boolean),
        prompt: details.prompt.name,
        promptReasons: details.prompt.reasons,
        accountId: request.auth?.user.id ?? null,
        sessionAccountId: details.session?.accountId ?? null,
      });
    } catch {
      response.status(404).json({ error: "interaction_not_found" });
    }
  });

  router.post(
    "/:uid/complete",
    requireAuth,
    createRequireCsrf(sessions),
    async (request, response) => {
      const auth = request.auth;

      if (!auth) {
        response.status(401).json({ error: "unauthenticated" });
        return;
      }

      try {
        const details = await getProvider().interactionDetails(request, response);
        const clientId = stringParam(details.params.client_id);
        const scope = stringParam(details.params.scope) || "openid";

        if (!clientId) {
          response.status(400).json({ error: "invalid_interaction" });
          return;
        }

        const client = await database.oAuthClient.findUnique({
          where: { clientId },
          select: { id: true },
        });

        const provider = getProvider();
        const grant = new provider.Grant({
          accountId: auth.user.id,
          clientId,
        });
        grant.addOIDCScope(scope);
        const grantId = await grant.save();

        if (client) {
          await database.oAuthConsent.upsert({
            where: {
              userId_clientId: {
                userId: auth.user.id,
                clientId: client.id,
              },
            },
            create: {
              userId: auth.user.id,
              clientId: client.id,
              scopes: scope.split(" ").filter(Boolean),
              grantedAt: new Date(),
            },
            update: {
              scopes: scope.split(" ").filter(Boolean),
              grantedAt: new Date(),
              revokedAt: null,
            },
          });
        }

        const result: InteractionResults = {
          login: {
            accountId: auth.user.id,
            acr: "urn:spark-pass:loa:1",
            amr: ["pwd"],
            ts: Math.floor(Date.now() / 1000),
          },
          consent: { grantId },
        };

        await finish(request, response, result);
      } catch {
        response.status(400).json({ error: "interaction_failed" });
      }
    },
  );

  router.post("/:uid/deny", requireAuth, createRequireCsrf(sessions), async (request, response) => {
    try {
      await finish(request, response, {
        error: "access_denied",
        error_description: "The user denied the authorization request.",
      });
    } catch {
      response.status(400).json({ error: "interaction_failed" });
    }
  });

  return router;
}
