# Spark Pass Deepin Sync Server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone encrypted sync server that authenticates devices with Spark Pass OIDC and stores all 10 GXDE Cloud Sync modules, including Wi-Fi passwords, with server-managed encryption.

**Architecture:** New TypeScript service in `<workspace>/spark-pass-deepin-sync-server`. Spark Pass access tokens are verified via introspection; each device additionally presents a server-issued device token. Module payloads are encrypted with a per-account DEK, which is wrapped by a master key.

**Tech Stack:** Node.js 22, TypeScript 5.9, Express 5, Prisma 6, PostgreSQL 17, Redis 7, Zod 4, Vitest 5, Supertest 7.

**Spec:** `<workspace>/Spark-Passport/docs/superpowers/specs/2026-12-12-deepin-sync-design.md`

## Global Constraints

- Node.js `>=22.12 <25`; pnpm 10.
- Server must never log Wi-Fi passwords, tokens, DEKs or request bodies containing secrets.
- `SYNC_MASTER_KEY` is 64 lowercase hex characters.
- Server-managed encryption (Option C): server must be able to decrypt payloads.
- All sync APIs require a valid Spark Pass access token **and** a device token.
- Spark Pass access token audience/client must be the dedicated `deepin-sync` client.
- Database stores ciphertext only; no plaintext module payloads.
- Account deletion must delete wrapped DEKs (crypto-shredding).
- New project must not be placed inside the Spark Pass monorepo.

## Review Focus

- Wi-Fi password leakage through logs, error messages, audit metadata, Prisma query logs or test snapshots.
- A stolen Spark Pass access token without a device token being able to download passwords.
- Cross-account access via forged `accountId`/`deviceId` or module path traversal.
- Revision conflict causing silent data loss (last-write-wins without detection).
- Master-key rotation changing AAD/version semantics and making old ciphertext undecryptable.

---

### Task 1: Project skeleton and health

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.env.example`
- Create: `src/app.ts`, `src/server.ts`, `src/config/env.ts`, `src/routes/health.ts`
- Test: `src/routes/health.test.ts`

**Interfaces:**
- Produces: `createApp(): Express`, `loadConfig(env): AppConfig`

- [ ] **Step 1: Write the failing health test**

```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";

describe("health", () => {
  it("returns ok", async () => {
    const response = await request(createApp()).get("/health");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: "ok", service: "spark-pass-deepin-sync" });
  });
});
```

- [ ] **Step 2: Run test and verify it fails**

Run: `pnpm vitest run src/routes/health.test.ts`
Expected: FAIL because `createApp` does not exist.

- [ ] **Step 3: Implement skeleton**

`src/app.ts` creates Express, disables `x-powered-by`, parses JSON with a 1 MB limit, mounts `GET /health`, then a JSON 404 and error handler. `src/server.ts` loads config and listens on `SYNC_PORT` (default 4200). `src/config/env.ts` validates:

```text
NODE_ENV, SYNC_PORT, DATABASE_URL, REDIS_URL,
SPARK_PASS_ISSUER, SPARK_PASS_INTROSPECTION_CLIENT_ID,
SPARK_PASS_INTROSPECTION_CLIENT_SECRET,
SYNC_MASTER_KEY (64 hex),
SYNC_DEVICE_TOKEN_PEPPER (>=32 chars)
```

- [ ] **Step 4: Run test and typecheck**

Run: `pnpm vitest run src/routes/health.test.ts && pnpm tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add . && git commit -m "chore: scaffold deepin sync server"
```

---

### Task 2: Prisma schema and initial migration

**Files:**
- Create: `prisma/schema.prisma`, `prisma/migrations/<timestamp>_init/migration.sql`
- Create: `src/db/client.ts`
- Test: `src/db/schema.integration.test.ts`

**Interfaces:**
- Produces: `createDatabaseClient(): PrismaClient`

Schema models:

```text
SyncAccount(id uuid pk, sparkSub text unique, createdAt)
SyncDevice(id uuid pk, accountId uuid, name, platform, tokenHash unique, lastSeenAt, revokedAt, createdAt)
SyncRecord(accountId uuid, module text, revision bigint, ciphertext bytes, nonce bytes, dekVersion int, updatedAt, deleted bool, primary key(accountId,module))
SyncAccountKey(accountId uuid pk, wrappedDek bytes, wrapNonce bytes, masterKeyVersion int, createdAt)
SyncAuditLog(id uuid pk, accountId uuid, deviceId uuid?, action, module?, createdAt, metadata jsonb)
```

`SyncAccount.sparkSub` stores the Spark Pass `sub` (UUID string), separate from local account UUID.

- [ ] **Step 1: Write failing integration test** asserting migrations create the tables, `SyncRecord` unique key `(accountId, module)`, and device token hash unique.
- [ ] **Step 2: Run against real PostgreSQL; verify fail.**
- [ ] **Step 3: Add schema and generate migration** with `prisma migrate dev --name init`.
- [ ] **Step 4: Run test and Prisma validate.**
- [ ] **Step 5: Commit.**

---

### Task 3: Envelope encryption

**Files:**
- Create: `src/crypto/envelope.ts`
- Test: `src/crypto/envelope.test.ts`

**Interfaces:**
- Produces:
  - `generateDek(): Buffer`
  - `wrapDek(dek, masterKey, masterKeyVersion): { wrappedDek: Buffer; wrapNonce: Buffer }`
  - `unwrapDek(wrapped, masterKey): Buffer`
  - `encryptPayload(dek, plaintext, aad): { ciphertext: Buffer; nonce: Buffer }`
  - `decryptPayload(dek, ciphertext, nonce, aad): Buffer`

Use AES-256-GCM with 12-byte nonces. AAD:

```text
accountId + "\n" + module + "\n" + revision + "\n" + dekVersion
```

- [ ] **Step 1: Write failing tests** for roundtrip, tampered ciphertext, wrong AAD/revision, wrong key.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement minimal crypto.**
- [ ] **Step 4: Run tests.**
- [ ] **Step 5: Commit.**

---

### Task 4: Spark Pass token verification

**Files:**
- Create: `src/auth/spark-pass.ts`, `src/auth/token-cache.ts`
- Test: `src/auth/spark-pass.integration.test.ts`

**Interfaces:**
- Produces: `verifySparkPassToken(bearer: string): Promise<{ sub: string; clientId: string }>`

Call Spark Pass `/introspect` with `client_secret_basic` using the dedicated introspection client. Require:

- `active === true`
- `client_id === "deepin-sync"`
- `sub` present
- not expired

Cache only SHA-256(token) → `{sub, clientId, expiresAt}` for at most 60 seconds. Never cache/log raw token.

- [ ] **Step 1: Write failing test against a real local Spark Pass** (create a token through the test client; do not mock introspection).
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement verification and cache.**
- [ ] **Step 4: Run test.**
- [ ] **Step 5: Commit.**

---

### Task 5: Device registration and authentication

**Files:**
- Create: `src/auth/device.ts`, `src/routes/devices.ts`
- Test: `src/auth/device.integration.test.ts`

**Interfaces:**
- Produces:
  - `POST /v1/devices` body `{name, platform}` → `{deviceId, deviceToken}` (token shown once)
  - `authenticateDevice(accountId, deviceToken): Promise<Device>`
  - `revokeDevice(accountId, deviceId)`

Device token: 32 random bytes base64url; store HMAC-SHA256 with `SYNC_DEVICE_TOKEN_PEPPER`, not plaintext. Requests use `X-Device-Token`.

- [ ] **Step 1: Write failing tests** for registration, wrong token, revoked device, cross-account device.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests.**
- [ ] **Step 5: Commit.**

---

### Task 6: Sync records API

**Files:**
- Create: `src/routes/sync.ts`, `src/sync/service.ts`
- Test: `src/sync/sync.integration.test.ts`

**Interfaces:**
- `GET /v1/sync/:module` → `{module, revision, updatedAt, data}` or 404
- `PUT /v1/sync/:module` body `{baseRevision, updatedAt, data}` → record; 409 conflict with current
- `GET /v1/sync/status` → module revisions and last sync time
- `DELETE /v1/sync` → delete account records and DEK

Allowed modules exactly:

```text
network audio peripherals updater dock launcher background screensaver appearance power screen_edge
```

On first write, create `SyncAccount` (from `sub`) and `SyncAccountKey` with generated DEK. Encrypt with AAD. Never return ciphertext.

- [ ] **Step 1: Write failing tests** for first write/read roundtrip, revision increment, stale baseRevision 409, cross-account isolation, unknown module 404/400.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement service + routes.**
- [ ] **Step 4: Run tests.**
- [ ] **Step 5: Commit.**

---

### Task 7: Wi-Fi payload contract and secret handling

**Files:**
- Create: `src/sync/modules/network.ts`
- Test: `src/sync/network.test.ts`

**Interfaces:**
- Zod schema for network payload:
  - connections: array of `{ssid, security: "wpa-psk"|"wpa2-psk"|"wpa3-psk", password, hidden, autoconnect, priority}`
  - Reject `802.1x`, VPN, PPPoE, proxy credentials in v1 with 400 `unsupported_network_secret`.
- Ensure password never appears in errors/audit.

- [ ] **Step 1: Write failing tests** for valid PSK roundtrip, unsupported enterprise type, password absent from thrown error/audit.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement schema and validation in sync service.**
- [ ] **Step 4: Run tests.**
- [ ] **Step 5: Commit.**

---

### Task 8: Audit, rate limiting, request logging

**Files:**
- Create: `src/audit.ts`, `src/rate-limit.ts`, `src/middleware/access-log.ts`
- Test: `src/audit.integration.test.ts`

Audit actions: `device.registered`, `device.revoked`, `sync.read`, `sync.write`, `sync.conflict`, `sync.deleted`, `auth.denied`.

Rate limits: 120 reads/min/device, 30 writes/min/device. Logs include method/path/status only; no request body.

- [ ] **Step 1: Write failing tests** for audit rows, rate limit 429, no secret in logs.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests.**
- [ ] **Step 5: Commit.**

---

### Task 9: Key rotation and deletion

**Files:**
- Create: `src/crypto/rotation.ts`, `src/routes/account.ts`
- Test: `src/crypto/rotation.integration.test.ts`

- Rotate master key: unwrap each DEK with old key, wrap with new, update `masterKeyVersion`; payload `dekVersion` unchanged.
- Delete account: delete records, devices, keys, audit; response 204.
- Add admin-only CLI `pnpm rotate-master-key`.

- [ ] **Step 1: Write failing tests** for rotation preserving payload decryptability, deletion removing DEK and records.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests.**
- [ ] **Step 5: Commit.**

---

### Task 10: Docker, health, docs

**Files:**
- Create: `Dockerfile`, `docker-compose.yml`, `README.md`, `docs/API.md`, `.env.example`
- Test: health/readiness integration.

- [ ] **Step 1: Add readiness check** checking PostgreSQL and Redis.
- [ ] **Step 2: Add Docker Compose with server/PostgreSQL/Redis/Nginx, no DB/Redis public ports.**
- [ ] **Step 3: Add production preflight and backup instructions.**
- [ ] **Step 4: Run `docker compose config`, typecheck, full tests, build.**
- [ ] **Step 5: Commit.**

---

## Phase 1 Acceptance

- [ ] `pnpm test` passes against real PostgreSQL/Redis/Spark Pass.
- [ ] `GET /health` and readiness return 200.
- [ ] Device registration returns token once and rejects reuse after revoke.
- [ ] Sync payload is ciphertext in DB and decrypts only via authenticated server.
- [ ] Cross-account access returns 404/403.
- [ ] Stale revision returns 409.
- [ ] Wi-Fi PSK roundtrip works; secret not in logs/audit.
- [ ] Master-key rotation keeps data readable.
- [ ] Deleting account removes DEK and records.
