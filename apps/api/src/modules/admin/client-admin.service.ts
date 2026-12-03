import { createHash, randomBytes } from "node:crypto";

import type { DatabaseClient, OAuthClient, OAuthClientRedirectUri } from "@spark-pass/database";

import type { AuditService } from "../auth/audit.service.js";
import { encryptClientSecret } from "../oidc/secret-crypto.js";
import type { OidcProviderManager } from "../oidc/manager.js";

export const ADMIN_ALLOWED_SCOPES = ["openid", "profile", "email", "offline_access"] as const;

export type AdminAllowedScope = (typeof ADMIN_ALLOWED_SCOPES)[number];

export interface ClientInput {
  name: string;
  description?: string | null | undefined;
  clientType: "confidential" | "public";
  allowedScopes: AdminAllowedScope[];
  redirectUris: string[];
}

export interface ClientUpdateInput {
  name?: string | undefined;
  description?: string | null | undefined;
  isActive?: boolean | undefined;
  allowedScopes?: AdminAllowedScope[] | undefined;
  redirectUris?: string[] | undefined;
}

export class ClientNotFoundError extends Error {
  constructor() {
    super("OAuth client was not found.");
    this.name = "ClientNotFoundError";
  }
}

export class ClientValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClientValidationError";
  }
}

export class PublicClientSecretError extends Error {
  constructor() {
    super("Public clients do not have a client secret.");
    this.name = "PublicClientSecretError";
  }
}

type ClientWithRedirects = OAuthClient & { redirectUris: OAuthClientRedirectUri[] };

export function clientToDto(client: ClientWithRedirects) {
  return {
    id: client.id,
    clientId: client.clientId,
    name: client.name,
    description: client.description,
    clientType: client.clientType,
    allowedScopes: client.allowedScopes,
    redirectUris: client.redirectUris.map((entry) => entry.uri),
    isActive: client.isActive,
    archivedAt: client.archivedAt,
    createdAt: client.createdAt,
    updatedAt: client.updatedAt,
  };
}

function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function generateClientId(): string {
  return `sp-${randomBytes(12).toString("hex")}`;
}

function uniqueScopes(scopes: AdminAllowedScope[]): AdminAllowedScope[] {
  return [...new Set(scopes)];
}

function assertValidScopes(scopes: AdminAllowedScope[]): void {
  if (!scopes.includes("openid")) {
    throw new ClientValidationError("The openid scope is required.");
  }
}

function uniqueUris(uris: string[]): string[] {
  return [...new Set(uris)];
}

export class ClientAdminService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly encryptionKey: string,
    private readonly manager: OidcProviderManager,
    private readonly audit: AuditService,
  ) {}

  async list(includeArchived: boolean) {
    const clients = await this.database.oAuthClient.findMany({
      where: includeArchived ? {} : { archivedAt: null },
      include: { redirectUris: true },
      orderBy: { createdAt: "desc" },
    });

    return clients.map(clientToDto);
  }

  async get(id: string) {
    const client = await this.database.oAuthClient.findUnique({
      where: { id },
      include: { redirectUris: true },
    });

    if (!client) {
      throw new ClientNotFoundError();
    }

    return clientToDto(client);
  }

  async create(input: ClientInput, actorUserId: string) {
    const scopes = uniqueScopes(input.allowedScopes);
    const redirectUris = uniqueUris(input.redirectUris);

    assertValidScopes(scopes);

    if (redirectUris.length === 0) {
      throw new ClientValidationError("At least one redirect URI is required.");
    }

    const isPublic = input.clientType === "public";
    const secret = isPublic ? null : randomBytes(32).toString("base64url");

    const client = await this.database.oAuthClient.create({
      data: {
        clientId: generateClientId(),
        name: input.name,
        description: input.description ?? null,
        clientType: input.clientType,
        allowedScopes: scopes,
        ...(secret
          ? {
              clientSecretHash: hashSecret(secret),
              clientSecretEncrypted: encryptClientSecret(secret, this.encryptionKey),
            }
          : {}),
        redirectUris: {
          create: redirectUris.map((uri) => ({ uri })),
        },
      },
      include: { redirectUris: true },
    });

    await this.audit.record({
      action: "client.created",
      actorUserId,
      targetType: "oauth_client",
      targetId: client.id,
      metadata: {
        clientId: client.clientId,
        clientType: client.clientType,
        scopes: scopes.join(" "),
      },
    });

    await this.manager.reload();

    return {
      client: clientToDto(client),
      clientSecret: secret,
    };
  }

  async update(id: string, input: ClientUpdateInput, actorUserId: string) {
    const existing = await this.database.oAuthClient.findUnique({
      where: { id },
      include: { redirectUris: true },
    });

    if (!existing || existing.archivedAt) {
      throw new ClientNotFoundError();
    }

    const scopes = input.allowedScopes ? uniqueScopes(input.allowedScopes) : undefined;
    const redirectUris = input.redirectUris ? uniqueUris(input.redirectUris) : undefined;

    if (scopes) {
      assertValidScopes(scopes);
    }

    if (redirectUris && redirectUris.length === 0) {
      throw new ClientValidationError("At least one redirect URI is required.");
    }

    const client = await this.database.$transaction(async (transaction) => {
      const updated = await transaction.oAuthClient.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(scopes ? { allowedScopes: scopes } : {}),
        },
      });

      if (redirectUris) {
        await transaction.oAuthClientRedirectUri.deleteMany({ where: { clientId: id } });
        await transaction.oAuthClientRedirectUri.createMany({
          data: redirectUris.map((uri) => ({ clientId: id, uri })),
        });
      }

      return transaction.oAuthClient.findUniqueOrThrow({
        where: { id: updated.id },
        include: { redirectUris: true },
      });
    });

    await this.audit.record({
      action: "client.updated",
      actorUserId,
      targetType: "oauth_client",
      targetId: client.id,
      metadata: {
        clientId: client.clientId,
        changed: Object.keys(input),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(scopes ? { scopes: scopes.join(" ") } : {}),
      },
    });

    await this.manager.reload();

    return clientToDto(client);
  }

  async rotateSecret(id: string, actorUserId: string) {
    const client = await this.database.oAuthClient.findUnique({ where: { id } });

    if (!client || client.archivedAt) {
      throw new ClientNotFoundError();
    }

    if (client.clientType === "public") {
      throw new PublicClientSecretError();
    }

    const secret = randomBytes(32).toString("base64url");

    await this.database.oAuthClient.update({
      where: { id },
      data: {
        clientSecretHash: hashSecret(secret),
        clientSecretEncrypted: encryptClientSecret(secret, this.encryptionKey),
      },
    });

    await this.audit.record({
      action: "client.secret_rotated",
      actorUserId,
      targetType: "oauth_client",
      targetId: id,
      metadata: { clientId: client.clientId },
    });

    await this.manager.reload();

    return secret;
  }

  async archive(id: string, actorUserId: string) {
    const client = await this.database.oAuthClient.findUnique({ where: { id } });

    if (!client || client.archivedAt) {
      throw new ClientNotFoundError();
    }

    await this.database.oAuthClient.update({
      where: { id },
      data: { archivedAt: new Date(), isActive: false },
    });

    await this.audit.record({
      action: "client.archived",
      actorUserId,
      targetType: "oauth_client",
      targetId: id,
      metadata: { clientId: client.clientId },
    });

    await this.manager.reload();
  }
}

export { hashSecret };
