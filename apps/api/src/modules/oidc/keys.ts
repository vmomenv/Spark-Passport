import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes } from "node:crypto";

import type { DatabaseClient, SigningKey } from "@spark-pass/database";
import type { Configuration } from "oidc-provider";

type Jwks = NonNullable<Configuration["jwks"]>;

function toJwk(row: SigningKey) {
  const privateKey = createPrivateKey(row.privateKeyPem);
  const jwk = privateKey.export({ format: "jwk" });

  return {
    ...jwk,
    kid: row.kid,
    alg: row.algorithm,
    use: "sig",
  };
}

export async function createSigningKey(database: DatabaseClient): Promise<SigningKey> {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const kid = randomBytes(12).toString("base64url");

  return database.signingKey.create({
    data: {
      kid,
      algorithm: "RS256",
      publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
      privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      isActive: true,
    },
  });
}

export async function loadOrCreateSigningKeys(database: DatabaseClient): Promise<Jwks> {
  let rows = await database.signingKey.findMany({
    where: { isActive: true },
    orderBy: { createdAt: "desc" },
  });

  if (rows.length === 0) {
    rows = [await createSigningKey(database)];
  }

  return { keys: rows.map(toJwk) };
}

export function publicKeyPemFor(row: SigningKey): string {
  return createPublicKey(row.publicKeyPem).export({ type: "spki", format: "pem" }).toString();
}
