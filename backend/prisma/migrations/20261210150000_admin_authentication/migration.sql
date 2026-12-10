-- CreateEnum
CREATE TYPE "AdminSessionEndReason" AS ENUM ('MANUAL', 'TIMEOUT', 'SUPERSEDED', 'FORCED', 'EXPIRED');

-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN     "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "last_failed_login_at" TIMESTAMPTZ(3),
ADD COLUMN     "password_changed_at" TIMESTAMPTZ(3),
ADD COLUMN     "password_hash" VARCHAR(255),
ADD COLUMN     "totp_secret" VARCHAR(255),
ADD COLUMN     "two_factor_failed_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "two_factor_locked_until" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "admin_sessions" (
    "id" UUID NOT NULL,
    "admin_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "end_reason" "AdminSessionEndReason",
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(400),
    "two_factor" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_sessions_admin_user_id_ended_at_idx" ON "admin_sessions"("admin_user_id", "ended_at");

-- CreateIndex
CREATE INDEX "admin_sessions_created_at_idx" ON "admin_sessions"("created_at");

-- AddForeignKey
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

