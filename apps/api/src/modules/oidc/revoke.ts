import type { DatabaseClient } from "@spark-pass/database";

/**
 * Removes all oidc-provider artifacts bound to an account: grants, access
 * tokens, refresh tokens, authorization codes and provider sessions.
 *
 * Used when a Flarum account is suspended or deleted so existing OIDC tokens
 * cannot outlive the account state.
 */
export async function revokeOidcArtifactsForAccount(
  database: DatabaseClient,
  accountId: string,
): Promise<number> {
  return database.$executeRaw`
    DELETE FROM "oidc_payloads"
    WHERE "payload"->>'accountId' = ${accountId}
  `;
}

export async function revokeOidcArtifactsForAccountAndClient(
  database: DatabaseClient,
  accountId: string,
  clientId: string,
): Promise<number> {
  return database.$executeRaw`
    DELETE FROM "oidc_payloads"
    WHERE "payload"->>'accountId' = ${accountId}
      AND "payload"->>'clientId' = ${clientId}
  `;
}
