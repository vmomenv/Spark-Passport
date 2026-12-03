import { Router } from "express";
import type Provider from "oidc-provider";
import type { InteractionResults } from "oidc-provider";

import { createLoadSession, requireAuth, createRequireCsrf } from "../auth/auth.middleware.js";
import { SessionService } from "../auth/session.service.js";

export interface InteractionRouterDependencies {
  getProvider: () => Provider;
  sessions: SessionService;
  secureCookies: boolean;
}

function stringParam(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function createInteractionRouter(dependencies: InteractionRouterDependencies): Router {
  const { getProvider, sessions, secureCookies } = dependencies;
  const router: Router = Router();

  router.use(createLoadSession(sessions, secureCookies));

  router.get("/:uid", async (request, response) => {
    try {
      const details = await getProvider().interactionDetails(request, response);

      response.json({
        uid: details.uid,
        clientId: stringParam(details.params.client_id),
        scope: stringParam(details.params.scope),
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

        const provider = getProvider();
        const grant = new provider.Grant({
          accountId: auth.user.id,
          clientId,
        });
        grant.addOIDCScope(scope);
        const grantId = await grant.save();

        const result: InteractionResults = {
          login: {
            accountId: auth.user.id,
            acr: "urn:spark-pass:loa:1",
            amr: ["pwd"],
            ts: Math.floor(Date.now() / 1000),
          },
          consent: { grantId },
        };

        await getProvider().interactionFinished(request, response, result, {
          mergeWithLastSubmission: true,
        });
      } catch {
        response.status(400).json({ error: "interaction_failed" });
      }
    },
  );

  return router;
}
