/**
 * Scopes supported by the first release of Spark Pass.
 * `groups` and `offline_access` are intentionally not enabled yet.
 */
export const SUPPORTED_SCOPES = ["openid", "profile", "email"] as const;

export type SupportedScope = (typeof SUPPORTED_SCOPES)[number];

export const DEFAULT_SCOPES: readonly SupportedScope[] = ["openid"];

/**
 * Token lifetimes in seconds, as required by AGENTS.md section 8.
 */
export const TOKEN_TTL_SECONDS = {
  accessToken: 15 * 60,
  authorizationCode: 60,
  refreshToken: 30 * 24 * 60 * 60,
} as const;

/**
 * Session lifetime limits, as required by AGENTS.md section 11.
 */
export const SESSION_TTL_SECONDS = {
  idle: 7 * 24 * 60 * 60,
  absolute: 30 * 24 * 60 * 60,
} as const;

export const IDENTITY_PROVIDERS = ["flarum"] as const;
export type IdentityProvider = (typeof IDENTITY_PROVIDERS)[number];
