import type { RequestHandler } from "express";

import type { AuditService } from "../auth/audit.service.js";

export function createRequireAdmin(audit: AuditService): RequestHandler {
  return (request, response, next) => {
    const auth = request.auth;

    if (!auth) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    if (!auth.user.isAdmin) {
      void audit.record({
        action: "admin.access_denied",
        actorUserId: auth.user.id,
        metadata: {
          method: request.method,
          path: request.path,
        },
      });
      response.status(403).json({ error: "forbidden" });
      return;
    }

    next();
  };
}
