---
name: spark-pass-oidc-integration
description: Use when adding Spark Pass (星火通行证) login/SSO to a web app, SPA, mobile app or backend. Provides the correct OIDC flow, security requirements and acceptance tests.
---

# Spark Pass OIDC Integration

Spark Pass is an OpenID Connect Provider and SSO identity provider for the Spark ecosystem.
Applications authenticate users through Spark Pass; they must never call Flarum directly.

Full reference: [`docs/oidc-integration.md`](../../docs/oidc-integration.md)

## Use this skill when

- Adding “使用星火通行证登录 / Sign in with Spark Pass”.
- Implementing OIDC Authorization Code + PKCE.
- Adding cross-project SSO.
- Reviewing an integration for security issues.

## Required inputs

Before writing code, obtain:

1. Application type: `confidential` (server-side) or `public` (SPA/mobile).
2. `client_id` and, only for confidential clients, `client_secret`.
3. Registered exact redirect URI(s).
4. Allowed scopes.
5. Issuer URL (production: `https://passport.spark-app.store`).

If a Client does not exist, an administrator must create it at `/admin/apps` or via the admin API.
Never invent a client secret or reuse another application's client.

## Workflow

1. Fetch Discovery:
   `GET {issuer}/.well-known/openid-configuration`
   Use its endpoints; do not hardcode paths other than the issuer.
2. Use a maintained OIDC library:
   - Node server: `openid-client`
   - SPA: `oidc-client-ts`
   - Python: `authlib`
   - Java: Spring Security / Nimbus
   - Go: `golang.org/x/oauth2` + `go-oidc`
3. Start Authorization Code flow with:
   - `response_type=code`
   - `code_challenge_method=S256`
   - random `state`
   - random `nonce`
   - exact `redirect_uri`
   - requested scopes (`openid` required)
4. Store `state`, `nonce` and PKCE verifier in the user's server-side session (or SPA session storage).
5. On callback: verify `state`, exchange code at `/token` with the PKCE verifier.
6. Validate the ID Token signature via JWKS and validate `iss`, `aud`, `exp`, `nonce`.
7. Call `/userinfo` with the Access Token to obtain profile/email claims.
8. Identify users by `sub` (Spark Pass UUID). Never use Flarum User ID or email as the primary key.
9. Implement Refresh Token rotation if `offline_access` is requested. Persist the rotated token.
10. Implement local logout and clearly document how to perform global Spark Pass logout.

## Key facts

- Issuer: `https://passport.spark-app.store` (local: `http://localhost:3000`)
- Authorization: `/auth`
- Token: `/token`
- UserInfo: `/userinfo`
- JWKS: `/jwks`
- Revocation: `/revoke`
- Introspection: `/introspect`
- Scopes: `openid`, `profile`, `email`, `offline_access`
- Access Token: 15 minutes, opaque
- Authorization Code: 60 seconds, single use
- Refresh Token: 30 days, rotating, reuse revokes the grant
- Confidential clients: `client_secret_basic`
- Public clients: `none` + PKCE required

## SSO behaviour

- The first app login creates a Spark Pass browser session.
- A second app reuses that session and must not ask for the password again.
- Each application still receives its own tokens.
- Logging out of one application does not end Spark Pass SSO.
- Use Spark Pass `/logout` (or RP-initiated logout) to end global SSO.

## Guardrails

- NEVER call Flarum's login endpoint or Bridge directly from the application.
- NEVER put a Client Secret in SPA/mobile/front-end code.
- NEVER implement JWT signing/verification, PKCE or OAuth crypto manually.
- NEVER accept arbitrary redirect URIs.
- NEVER log passwords, access tokens, refresh tokens or session cookies.
- Do not use the password grant or implicit flow.
- Do not trust user IDs/emails supplied by the browser.

## Required tests

- Successful Authorization Code + PKCE flow.
- Wrong `state`, wrong `nonce`, wrong PKCE verifier.
- Unregistered redirect URI.
- Disabled client.
- Expired and reused authorization code.
- Refresh rotation; reused refresh token invalidates the grant.
- Revoked access token rejected by UserInfo.
- Second independent app logs in without password (SSO).

## Reference implementations in this repository

- `demo/web-app` — Express + openid-client, confidential client.
- `demo/spa` — Vite + oidc-client-ts, public client, PKCE.
- `tests/e2e/demo-sso.spec.ts` — real cross-project SSO test.

## Deliverables expected from an AI agent

- Working login/callback/logout routes.
- Secure session/token storage.
- Correct ID Token validation.
- UserInfo-based profile display.
- SSO test evidence using two independent clients.
- Documentation of issuer, client ID, redirect URI, scopes and logout behaviour.
