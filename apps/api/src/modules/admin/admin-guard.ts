import type { RequestHandler } from "express";

import { createLoadSession, requireAuth } from "../auth/auth.middleware.js";
import type { AuditService } from "../auth/audit.service.js";
import type { SessionService } from "../auth/session.service.js";
import { createRequireAdmin } from "./admin-auth.js";

export function createAdminGuard(input: {
  sessions: SessionService;
  audit: AuditService;
  secureCookies: boolean;
}): RequestHandler[] {
  const accessLogger: RequestHandler = async (request, _response, next) => {
    try {
      if (!request.adminAccessLogged) {
        request.adminAccessLogged = true;
        await input.audit.record({
          action: "admin.api_access",
          actorUserId: request.auth!.user.id,
          metadata: { method: request.method, path: request.path },
        });
      }
      next();
    } catch (error) {
      next(error);
    }
  };

  return [
    createLoadSession(input.sessions, input.secureCookies),
    requireAuth,
    createRequireAdmin(input.audit),
    accessLogger,
  ];
}
