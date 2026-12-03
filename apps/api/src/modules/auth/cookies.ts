import type { CookieOptions, Response } from "express";

import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME } from "./session.service.js";
import {
  OIDC_INTERACTION_COOKIE,
  OIDC_RESUME_COOKIE,
  OIDC_SESSION_COOKIE,
} from "../oidc/constants.js";

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function sessionCookieOptions(secure: boolean): CookieOptions {
  return {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_MS,
  };
}

export function csrfCookieOptions(secure: boolean): CookieOptions {
  return {
    httpOnly: false,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_MS,
  };
}

export function setAuthCookies(
  response: Response,
  input: { token: string; csrfToken: string; secure: boolean },
): void {
  response.cookie(SESSION_COOKIE_NAME, input.token, sessionCookieOptions(input.secure));
  response.cookie(CSRF_COOKIE_NAME, input.csrfToken, csrfCookieOptions(input.secure));
}

export function clearAuthCookies(response: Response, secure: boolean): void {
  response.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
  });
  response.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure,
    sameSite: "lax",
    path: "/",
  });

  for (const name of [OIDC_SESSION_COOKIE, OIDC_INTERACTION_COOKIE, OIDC_RESUME_COOKIE]) {
    response.clearCookie(name, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
    });
  }
}
