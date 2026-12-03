-- Controlled Spark Pass administrators, independent of Flarum groups.
ALTER TABLE "users" ADD COLUMN "is_admin" BOOLEAN NOT NULL DEFAULT false;

-- Archived OAuth clients stay in the database for audit but are inactive.
ALTER TABLE "oauth_clients" ADD COLUMN "archived_at" TIMESTAMP(3);
CREATE INDEX "oauth_clients_is_active_idx" ON "oauth_clients"("is_active");
