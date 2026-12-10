-- CreateEnum
CREATE TYPE "MemberAccountStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED');

-- CreateTable
CREATE TABLE "member_accounts" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "status" "MemberAccountStatus" NOT NULL DEFAULT 'PENDING',
    "email" VARCHAR(254) NOT NULL,
    "password_hash" VARCHAR(255),
    "invitation_token_hash" CHAR(64),
    "invitation_expires_at" TIMESTAMPTZ(3),
    "invited_at" TIMESTAMPTZ(3) NOT NULL,
    "invites_day" DATE,
    "invites_today" INTEGER NOT NULL DEFAULT 0,
    "activated_at" TIMESTAMPTZ(3),
    "terms_version" INTEGER,
    "terms_accepted_at" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "sessions_revoked_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoke_reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "member_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "member_accounts_member_id_key" ON "member_accounts"("member_id");

-- CreateIndex
CREATE UNIQUE INDEX "member_accounts_invitation_token_hash_key" ON "member_accounts"("invitation_token_hash");

-- CreateIndex
CREATE INDEX "member_accounts_status_idx" ON "member_accounts"("status");

-- AddForeignKey
ALTER TABLE "member_accounts" ADD CONSTRAINT "member_accounts_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

