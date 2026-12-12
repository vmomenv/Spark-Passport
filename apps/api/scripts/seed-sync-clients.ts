import "./load-env.js";

import { createHash } from "node:crypto";

import { createDatabaseClient } from "@spark-pass/database";

import { encryptClientSecret } from "../src/modules/oidc/secret-crypto.js";

const encryptionKey = process.env.CLIENT_SECRET_ENCRYPTION_KEY;

if (!encryptionKey) {
  throw new Error("CLIENT_SECRET_ENCRYPTION_KEY is required.");
}

const introspectionSecret = process.env.SYNC_INTROSPECTION_SECRET;

if (!introspectionSecret || introspectionSecret.length < 32) {
  throw new Error("SYNC_INTROSPECTION_SECRET must be at least 32 characters.");
}

const redirectUris = (
  process.env.DEEPIN_SYNC_REDIRECT_URIS ??
  "http://127.0.0.1:53683/callback,http://127.0.0.1:53700/callback"
)
  .split(",")
  .map((uri) => uri.trim())
  .filter(Boolean);

const database = createDatabaseClient();

async function upsertClient(input: {
  clientId: string;
  name: string;
  description: string;
  clientType: "confidential" | "public";
  secret?: string;
  redirectUris: string[];
  scopes: string[];
}) {
  const existing = await database.oAuthClient.findUnique({
    where: { clientId: input.clientId },
  });

  const data = {
    name: input.name,
    description: input.description,
    clientType: input.clientType,
    allowedScopes: input.scopes,
    isActive: true,
    archivedAt: null,
    ...(input.secret
      ? {
          clientSecretHash: createHash("sha256").update(input.secret).digest("hex"),
          clientSecretEncrypted: encryptClientSecret(input.secret, encryptionKey),
        }
      : {}),
  };

  if (existing) {
    await database.$transaction(async (transaction) => {
      await transaction.oAuthClient.update({ where: { id: existing.id }, data });
      await transaction.oAuthClientRedirectUri.deleteMany({
        where: { clientId: existing.id },
      });
      await transaction.oAuthClientRedirectUri.createMany({
        data: input.redirectUris.map((uri) => ({ clientId: existing.id, uri })),
      });
    });
    return existing.id;
  }

  await database.oAuthClient.create({
    data: {
      clientId: input.clientId,
      ...data,
      redirectUris: { create: input.redirectUris.map((uri) => ({ uri })) },
    },
  });
}

await upsertClient({
  clientId: "deepin-sync",
  name: "Deepin Sync Client",
  description: "GXDE 云同步原生客户端：系统浏览器 + 回环回调 + PKCE",
  clientType: "public",
  redirectUris,
  scopes: ["openid", "profile", "email", "offline_access"],
});

await upsertClient({
  clientId: "deepin-sync-server",
  name: "Deepin Sync Server",
  description: "同步服务端 introspection 专用机密客户端",
  clientType: "confidential",
  secret: introspectionSecret,
  redirectUris: ["https://sync.spark-app.store/oauth/callback"],
  scopes: ["openid"],
});

console.log(
  JSON.stringify(
    {
      "deepin-sync": {
        client_id: "deepin-sync",
        client_type: "public",
        redirect_uris: redirectUris,
        scopes: ["openid", "profile", "email", "offline_access"],
      },
      "deepin-sync-server": {
        client_id: "deepin-sync-server",
        client_type: "confidential",
        scopes: ["openid"],
      },
    },
    null,
    2,
  ),
);

await database.$disconnect();
