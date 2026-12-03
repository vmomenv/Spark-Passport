/**
 * Real end-to-end smoke test:
 * Flarum password login -> Spark Pass session -> OIDC code flow -> UserInfo.
 *
 * Requires a running local Flarum, Spark Pass API, and a seeded demo client.
 * Usage:
 *   DEMO_CLIENT_SECRET=... node deploy/local-flarum/full-stack-smoke.mjs
 */
import { createHash } from "node:crypto";

const apiBase = process.env.SPARK_PASS_API_URL ?? "http://localhost:3000";
const clientId = process.env.DEMO_CLIENT_ID ?? "local-demo";
const clientSecret = process.env.DEMO_CLIENT_SECRET;
const redirectUri = process.env.DEMO_REDIRECT_URI ?? "http://localhost:9999/cb";
const identification = process.env.FLARUM_ADMIN_USERNAME ?? "admin";
const password = process.env.FLARUM_ADMIN_PASSWORD ?? "admin_local_password";
const jar = new Map();

if (!clientSecret) {
  throw new Error("DEMO_CLIENT_SECRET is required.");
}

function capture(response) {
  for (const cookie of response.headers.getSetCookie?.() ?? []) {
    const [pair] = cookie.split(";");
    const index = pair.indexOf("=");
    jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
}

function cookieHeader() {
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function request(path, options = {}) {
  const response = await fetch(apiBase + path, {
    ...options,
    redirect: "manual",
    headers: { ...(options.headers ?? {}), Cookie: cookieHeader() },
  });
  capture(response);
  return response;
}

const csrfResponse = await request("/api/auth/csrf");
const { csrfToken } = await csrfResponse.json();
const loginResponse = await request("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
  body: JSON.stringify({ identification, password }),
});
const login = await loginResponse.json();

if (loginResponse.status !== 200) {
  throw new Error(`Login failed: ${loginResponse.status} ${JSON.stringify(login)}`);
}

console.log(`Login OK: ${login.user.username} <${login.user.email}>`);

const verifier = "local-verifier-0123456789abcdefghijklmnopqrstuvwxyz";
const challenge = createHash("sha256").update(verifier).digest("base64url");
const query = new URLSearchParams({
  client_id: clientId,
  redirect_uri: redirectUri,
  response_type: "code",
  scope: "openid profile email offline_access",
  prompt: "consent",
  state: "local-state",
  nonce: "local-nonce",
  code_challenge: challenge,
  code_challenge_method: "S256",
});

let response = await request(`/auth?${query}`);
let location = response.headers.get("location") ?? "";
const interactionUrl = new URL(location, apiBase);
const uid = interactionUrl.searchParams.get("uid") ?? interactionUrl.pathname.split("/").pop();

if (
  !uid ||
  (!interactionUrl.pathname.startsWith("/interaction/") && interactionUrl.pathname !== "/authorize")
) {
  throw new Error(`Expected interaction redirect, got ${response.status} ${location}`);
}
response = await request(`/interaction/${uid}/complete`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-CSRF-Token": login.csrfToken },
  body: "{}",
});

const resume = new URL(response.headers.get("location") ?? "", apiBase);
if (!resume.pathname.startsWith("/auth/")) {
  throw new Error(`Expected authorization resume, got ${response.status}`);
}

response = await request(`${resume.pathname}${resume.search}`);
location = response.headers.get("location") ?? "";

if (!location.startsWith(redirectUri)) {
  throw new Error(`Expected client redirect, got ${location}`);
}

const code = new URL(location).searchParams.get("code");
const tokenResponse = await fetch(`${apiBase}/token`, {
  method: "POST",
  headers: {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
  },
  body: new URLSearchParams({
    grant_type: "authorization_code",
    code: code ?? "",
    redirect_uri: redirectUri,
    code_verifier: verifier,
  }),
});
const tokens = await tokenResponse.json();

if (tokenResponse.status !== 200) {
  throw new Error(`Token exchange failed: ${tokenResponse.status} ${JSON.stringify(tokens)}`);
}

const rotatedResponse = await fetch(`${apiBase}/token`, {
  method: "POST",
  headers: {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
  },
  body: new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: tokens.refresh_token ?? "",
  }),
});

if (rotatedResponse.status !== 200) {
  throw new Error(`Refresh rotation failed: ${rotatedResponse.status}`);
}

const userinfoResponse = await fetch(`${apiBase}/userinfo`, {
  headers: { Authorization: `Bearer ${tokens.access_token}` },
});
const userinfo = await userinfoResponse.json();

if (userinfoResponse.status !== 200 || userinfo.sub !== login.user.id) {
  throw new Error(`UserInfo failed: ${userinfoResponse.status} ${JSON.stringify(userinfo)}`);
}

console.log(`OIDC OK: sub=${userinfo.sub} refresh=rotated`);
console.log("FULL STACK SMOKE PASSED");
