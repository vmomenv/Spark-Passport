import type { RequestHandler } from "express";

import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SessionService,
  tokensEqual,
} from "./session.service.js";

export function createLoadSession(
  sessions: SessionService,
  secureCookies: boolean,
): RequestHandler {
  return async (request, response, next) => {
    try {
      const token: unknown = request.cookies?.[SESSION_COOKIE_NAME];

      if (typeof token === "string" && token.length > 0) {
        const authenticated = await sessions.authenticate(token);

        if (authenticated) {
          request.auth = authenticated;
        } else {
          response.clearCookie(SESSION_COOKIE_NAME, {
            httpOnly: true,
            secure: secureCookies,
            sameSite: "lax",
            path: "/",
          });
        }
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

export const requireAuth: RequestHandler = (request, response, next) => {
  if (!request.auth) {
    response.status(401).json({ error: "unauthenticated" });
    return;
  }

  next();
};

export function createRequireCsrf(sessions: SessionService): RequestHandler {
  return (request, response, next) => {
    const auth = request.auth;

    if (!auth) {
      response.status(401).json({ error: "unauthenticated" });
      return;
    }

    const provided = request.get("X-CSRF-Token");

    if (!sessions.verifyCsrf(auth.session, provided)) {
      response.status(403).json({ error: "invalid_csrf" });
      return;
    }

    next();
  };
}

/**
 * Double-submit CSRF check for the unauthenticated login endpoint.
 */
export const requireLoginCsrf: RequestHandler = (request, response, next) => {
  const cookieToken: unknown = request.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = request.get("X-CSRF-Token");

  if (
    typeof cookieToken !== "string" ||
    cookieToken.length < 32 ||
    !headerToken ||
    !tokensEqual(cookieToken, headerToken)
  ) {
    response.status(403).json({ error: "invalid_csrf" });
    return;
  }

  next();
};
