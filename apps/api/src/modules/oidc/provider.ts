import type { DatabaseClient } from "@spark-pass/database";
import { Provider, type Configuration } from "oidc-provider";

import { OIDC_INTERACTION_COOKIE, OIDC_RESUME_COOKIE, OIDC_SESSION_COOKIE } from "./constants.js";
import { loadOidcClients } from "./clients.js";
import { loadOrCreateSigningKeys } from "./keys.js";
import { createPostgresOidcAdapter } from "./adapter.js";

export interface CreateOidcProviderOptions {
  database: DatabaseClient;
  issuer: string;
  sessionSecret: string;
  clientSecretEncryptionKey: string;
  secureCookies: boolean;
  trustProxy?: boolean;
  webUrl?: string;
}

const ACCESS_TOKEN_TTL = 15 * 60;
const ID_TOKEN_TTL = 15 * 60;
const AUTHORIZATION_CODE_TTL = 60;
const REFRESH_TOKEN_TTL = 30 * 24 * 60 * 60;

export async function createOidcProvider(options: CreateOidcProviderOptions): Promise<Provider> {
  const [clients, jwks] = await Promise.all([
    loadOidcClients(options.database, options.clientSecretEncryptionKey),
    loadOrCreateSigningKeys(options.database),
  ]);

  const configuration: Configuration = {
    adapter: createPostgresOidcAdapter(options.database),
    clients,
    jwks,
    claims: {
      openid: ["sub"],
      profile: ["name", "preferred_username", "picture", "updated_at"],
      email: ["email", "email_verified"],
    },
    scopes: ["openid", "profile", "email", "offline_access"],
    responseTypes: ["code"],
    subjectTypes: ["public"],
    clientAuthMethods: ["client_secret_basic", "client_secret_post", "none"],
    cookies: {
      keys: [options.sessionSecret],
      names: {
        session: OIDC_SESSION_COOKIE,
        interaction: OIDC_INTERACTION_COOKIE,
        resume: OIDC_RESUME_COOKIE,
      },
      long: { httpOnly: true, sameSite: "lax", secure: options.secureCookies, path: "/" },
      short: { httpOnly: true, sameSite: "lax", secure: options.secureCookies, path: "/" },
    },
    features: {
      devInteractions: { enabled: false },
      revocation: { enabled: true },
      introspection: { enabled: true },
      userinfo: { enabled: true },
      rpInitiatedLogout: { enabled: true },
    },
    pkce: {
      required: () => true,
    },
    ttl: {
      AccessToken: ACCESS_TOKEN_TTL,
      IdToken: ID_TOKEN_TTL,
      AuthorizationCode: AUTHORIZATION_CODE_TTL,
      RefreshToken: REFRESH_TOKEN_TTL,
      Grant: REFRESH_TOKEN_TTL,
      Session: 30 * 24 * 60 * 60,
      Interaction: 60 * 60,
    },
    rotateRefreshToken: true,
    routes: {
      authorization: "/auth",
      token: "/token",
      userinfo: "/userinfo",
      revocation: "/revoke",
      introspection: "/introspect",
      jwks: "/jwks",
      end_session: "/session/end",
    },
    interactions: {
      url: (_ctx, interaction) =>
        options.webUrl
          ? `${options.webUrl.replace(/\/$/, "")}/authorize?uid=${encodeURIComponent(interaction.uid)}`
          : `/interaction/${interaction.uid}`,
    },
    async findAccount(_ctx, id) {
      const user = await options.database.user.findUnique({ where: { id } });

      if (!user || user.status !== "active") {
        return undefined;
      }

      return {
        accountId: user.id,
        async claims(_use, scope) {
          const claims: { sub: string; [key: string]: unknown } = { sub: user.id };
          const scopes = new Set(scope.split(" "));

          if (scopes.has("profile")) {
            claims.name = user.displayName ?? user.username;
            claims.preferred_username = user.username;
            claims.updated_at = Math.floor(user.updatedAt.getTime() / 1000);

            if (user.avatarUrl) {
              claims.picture = user.avatarUrl;
            }
          }

          if (scopes.has("email")) {
            claims.email = user.email;
            claims.email_verified = user.emailVerified;
          }

          return claims;
        },
      };
    },
  };

  const provider = new Provider(options.issuer, configuration);
  // oidc-provider is a standalone Koa application; Express's trust proxy
  // setting does not propagate to it. Without this it builds discovery and
  // authorization URLs from the http:// hop behind the reverse proxy.
  provider.proxy = options.trustProxy ?? false;
  return provider;
}
