import "dotenv/config";

import { createHash, randomBytes } from "node:crypto";

import { createDatabaseClient } from "@spark-pass/database";

import { encryptClientSecret } from "../src/modules/oidc/secret-crypto.js";

const clientId = process.env.DEMO_CLIENT_ID ?? "spark-store-demo";
const redirectUri = process.env.DEMO_REDIRECT_URI ?? "http://localhost:5173/callback";
const encryptionKey = process.env.CLIENT_SECRET_ENCRYPTION_KEY;
const database = createDatabaseClient();

if (!encryptionKey) {
  throw new Error("CLIENT_SECRET_ENCRYPTION_KEY is required.");
}

const secret = randomBytes(32).toString("base64url");

const client = await database.oAuthClient.upsert({
  where: { clientId },
  create: {
    clientId,
    name: "Spark Store Demo",
    description: "Local OIDC integration demo client.",
    clientType: "confidential",
    clientSecretHash: createHash("sha256").update(secret).digest("hex"),
    clientSecretEncrypted: encryptClientSecret(secret, encryptionKey),
    allowedScopes: ["openid", "profile", "email", "offline_access"],
    redirectUris: { create: [{ uri: redirectUri }] },
  },
  update: {
    clientSecretHash: createHash("sha256").update(secret).digest("hex"),
    clientSecretEncrypted: encryptClientSecret(secret, encryptionKey),
    isActive: true,
  },
});

console.log(
  JSON.stringify(
    {
      client_id: client.clientId,
      client_secret: secret,
      redirect_uri: redirectUri,
      note: "The client secret is shown once and stored encrypted.",
    },
    null,
    2,
  ),
);

await database.$disconnect();
