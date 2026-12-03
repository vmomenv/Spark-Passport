#!/usr/bin/env node
/**
 * Local smoke test for the Spark Pass bridge extension.
 *
 * Usage:
 *   FLARUM_BRIDGE_SECRET=... FLARUM_ADMIN_PASSWORD=... node deploy/local-flarum/bridge-smoke.mjs
 */
import { createHash, createHmac, randomUUID } from "node:crypto";

const baseUrl = process.env.FLARUM_BRIDGE_URL ?? "http://localhost:8080";
const secret = process.env.FLARUM_BRIDGE_SECRET ?? "local-bridge-secret-0123456789abcdef";
const identification = process.env.FLARUM_ADMIN_USERNAME ?? "admin";
const password = process.env.FLARUM_ADMIN_PASSWORD ?? "admin_local_password";

function sign(method, path, body) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const requestId = randomUUID();
  const canonical = [
    timestamp,
    requestId,
    method.toUpperCase(),
    path,
    createHash("sha256").update(body).digest("hex"),
  ].join("\n");

  return {
    timestamp,
    requestId,
    signature: createHmac("sha256", secret).update(canonical).digest("hex"),
  };
}

async function request(path, { method = "GET", body = "" } = {}) {
  const signed = sign(method, path, body);

  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Spark-Pass-Timestamp": signed.timestamp,
      "X-Spark-Pass-Request-Id": signed.requestId,
      "X-Spark-Pass-Signature": signed.signature,
    },
    ...(body ? { body } : {}),
  });
}

const failures = [];

const unsigned = await fetch(`${baseUrl}/api/spark-pass/users/1`);
if (unsigned.status !== 401) {
  failures.push(`unsigned bridge request should be 401, got ${unsigned.status}`);
}

const userResponse = await request("/api/spark-pass/users/1");

if (userResponse.status !== 200) {
  failures.push(`signed user lookup should be 200, got ${userResponse.status}`);
} else {
  const payload = await userResponse.json();
  if (!payload?.user?.username) {
    failures.push("signed user lookup returned no user");
  }
}

const authBody = JSON.stringify({ identification, password });
const authResponse = await request("/api/spark-pass/authenticate", {
  method: "POST",
  body: authBody,
});
const authPayload = await authResponse.json().catch(() => ({}));

if (authResponse.status !== 200 || authPayload?.success !== true) {
  failures.push(
    `password authentication should succeed, got ${authResponse.status} ${JSON.stringify(authPayload)}`,
  );
}

const wrongPassword = await request("/api/spark-pass/authenticate", {
  method: "POST",
  body: JSON.stringify({ identification, password: "definitely-wrong" }),
});
if (wrongPassword.status !== 401) {
  failures.push(`wrong password should be 401, got ${wrongPassword.status}`);
}

if (failures.length > 0) {
  console.error("Bridge smoke test failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Bridge smoke test passed: unsigned rejected, signed lookup and authentication OK.");
