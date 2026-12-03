import type { DatabaseClient } from "@spark-pass/database";
import type { ClientMetadata } from "oidc-provider";

import { decryptClientSecret } from "./secret-crypto.js";

/**
 * Loads registered clients from the database. Confidential secrets are stored
 * encrypted and are decrypted only into the oidc-provider process memory.
 */
export async function loadOidcClients(
  database: DatabaseClient,
  encryptionKey: string,
): Promise<ClientMetadata[]> {
  const rows = await database.oAuthClient.findMany({
    where: { isActive: true },
    include: { redirectUris: true },
    orderBy: { createdAt: "asc" },
  });

  return rows.map((row) => {
    const isPublic = row.clientType === "public";
    const redirectUris = row.redirectUris.map((entry) => entry.uri);

    if (redirectUris.length === 0) {
      throw new Error(`OAuth client ${row.clientId} has no redirect URI.`);
    }

    const metadata: ClientMetadata = {
      client_id: row.clientId,
      client_name: row.name,
      redirect_uris: redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: isPublic ? "none" : "client_secret_basic",
      scope: row.allowedScopes.join(" "),
    };

    if (!isPublic) {
      if (!row.clientSecretEncrypted) {
        throw new Error(`Confidential OAuth client ${row.clientId} has no stored secret.`);
      }

      metadata.client_secret = decryptClientSecret(row.clientSecretEncrypted, encryptionKey);
    }

    return metadata;
  });
}
