import "./load-env.js";

import { createHash, randomBytes } from "node:crypto";

import { createDatabaseClient } from "@spark-pass/database";

import { encryptClientSecret } from "../src/modules/oidc/secret-crypto.js";

const encryptionKey = process.env.CLIENT_SECRET_ENCRYPTION_KEY;

if (!encryptionKey) {
  throw new Error("CLIENT_SECRET_ENCRYPTION_KEY is required.");
}

const database = createDatabaseClient();

const webSecret = process.env.DEMO_WEB_CLIENT_SECRET ?? randomBytes(32).toString("base64url");
const redirects = {
  web: process.env.DEMO_WEB_REDIRECT_URI ?? "http://localhost:4101/callback",
  spa: process.env.DEMO_SPA_REDIRECT_URI ?? "http://localhost:4102/callback",
  linux: process.env.DEMO_LINUX_REDIRECT_URI ?? "http://127.0.0.1:53682/callback",
};

async function upsertClient(input: {
  clientId: string;
  name: string;
  description: string;
  clientType: "confidential" | "public";
  secret?: string;
  redirectUri: string;
}) {
  const existing = await database.oAuthClient.findUnique({
    where: { clientId: input.clientId },
  });

  const data = {
    name: input.name,
    description: input.description,
    clientType: input.clientType,
    allowedScopes: ["openid", "profile", "email", "offline_access"],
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
      await transaction.oAuthClientRedirectUri.create({
        data: { clientId: existing.id, uri: input.redirectUri },
      });
    });
    return existing.id;
  }

  const created = await database.oAuthClient.create({
    data: {
      clientId: input.clientId,
      ...data,
      redirectUris: { create: [{ uri: input.redirectUri }] },
    },
  });

  return created.id;
}

await upsertClient({
  clientId: "demo-web",
  name: "Spark Demo Web",
  description: "独立的 OIDC 服务端应用示例",
  clientType: "confidential",
  secret: webSecret,
  redirectUri: redirects.web,
});

await upsertClient({
  clientId: "demo-linux",
  name: "Spark Demo Linux",
  description: "Linux 原生应用示例：系统浏览器 + 回环回调 + PKCE",
  clientType: "public",
  redirectUri: redirects.linux,
});

await upsertClient({
  clientId: "demo-spa",
  name: "Spark Demo SPA",
  description: "独立的 OIDC 公共客户端示例（PKCE）",
  clientType: "public",
  redirectUri: redirects.spa,
});

console.log(
  JSON.stringify(
    {
      web: {
        client_id: "demo-web",
        client_secret: webSecret,
        redirect_uri: redirects.web,
      },
      spa: {
        client_id: "demo-spa",
        redirect_uri: redirects.spa,
        client_type: "public",
      },
      linux: {
        client_id: "demo-linux",
        redirect_uri: redirects.linux,
        client_type: "public",
      },
    },
    null,
    2,
  ),
);

await database.$disconnect();
