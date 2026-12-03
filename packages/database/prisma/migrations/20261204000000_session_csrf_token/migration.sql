-- Add the session-bound CSRF token hash used by authenticated mutations.
ALTER TABLE "login_sessions" ADD COLUMN "csrf_token_hash" TEXT NOT NULL DEFAULT '';
ALTER TABLE "login_sessions" ALTER COLUMN "csrf_token_hash" DROP DEFAULT;
