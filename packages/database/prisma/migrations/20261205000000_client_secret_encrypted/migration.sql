-- Encrypted client secret for oidc-provider client authentication.
-- The plaintext secret is never stored; the hash remains for rotation checks.
ALTER TABLE "oauth_clients" ADD COLUMN "client_secret_encrypted" TEXT;
