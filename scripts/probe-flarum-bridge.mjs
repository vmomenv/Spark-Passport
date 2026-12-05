#!/usr/bin/env node
/**
 * Verifies the production Flarum bridge secret without using any account
 * credentials. A 200/404 means the HMAC signature was accepted; 401/503 means
 * the secret is missing or mismatched.
 */
import { createHash, createHmac, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const baseUrl = (process.env.FLARUM_BRIDGE_URL ?? "").replace(/\/$/, "");
const secret = process.env.FLARUM_BRIDGE_SECRET;
const path = "/api/spark-pass/users/1";
const method = "GET";
const body = "";

if (!baseUrl || !secret) {
  console.error("FLARUM_BRIDGE_URL and FLARUM_BRIDGE_SECRET are required.");
  process.exit(1);
}

const timestamp = String(Math.floor(Date.now() / 1000));
const requestId = randomUUID();
const canonical = [
  timestamp,
  requestId,
  method,
  path,
  createHash("sha256").update(body).digest("hex"),
].join("\n");
const signature = createHmac("sha256", secret).update(canonical).digest("hex");

const response = await fetch(`${baseUrl}${path}`, {
  method,
  headers: {
    Accept: "application/json",
    "X-Spark-Pass-Timestamp": timestamp,
    "X-Spark-Pass-Request-Id": requestId,
    "X-Spark-Pass-Signature": signature,
  },
});

const text = await response.text();
console.log(`status=${response.status}`);
console.log(text.slice(0, 300));

if (response.status === 401 || response.status === 503) {
  console.error("Bridge signature was rejected. Check bridge_secret on both sides.");
  process.exit(1);
}

console.log("Bridge signature accepted.");
