import { PrismaClient } from "@prisma/client";
import type { Prisma } from "@prisma/client";

export { PrismaClient };
export type { Prisma };
export type {
  AuditLog,
  ExternalIdentity,
  LoginSession,
  OAuthClient,
  OAuthClientRedirectUri,
  OAuthConsent,
  OidcPayload,
  SigningKey,
  User,
  WebhookEvent,
} from "@prisma/client";
export { ClientType, IdentityProvider, UserStatus, WebhookStatus } from "@prisma/client";

export type DatabaseClient = PrismaClient;

/**
 * Creates a Prisma client. Callers own the lifecycle (connect/disconnect) so
 * tests and the API process can manage connections explicitly.
 */
export function createDatabaseClient(options?: Prisma.PrismaClientOptions): PrismaClient {
  return new PrismaClient(options);
}
