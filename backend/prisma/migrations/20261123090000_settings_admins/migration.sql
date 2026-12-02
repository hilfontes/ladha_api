-- UC-06 e UC-19: configurações (jóia/quotas, organização, parâmetros), termos versionados e
-- contas da administração.

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'ADMIN');

-- CreateEnum
CREATE TYPE "AdminStatus" AS ENUM ('ACTIVE', 'BLOCKED', 'DISABLED');

-- AlterTable
ALTER TABLE "fee_tables" ADD COLUMN     "created_by_name" VARCHAR(150) NOT NULL DEFAULT 'Sistema';

-- CreateTable
CREATE TABLE "system_settings" (
    "key" VARCHAR(40) NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_name" VARCHAR(150) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "terms_versions" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "content" TEXT NOT NULL,
    "published_at" TIMESTAMPTZ(3) NOT NULL,
    "published_by_name" VARCHAR(150) NOT NULL,

    CONSTRAINT "terms_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "phone" VARCHAR(20),
    "role" "AdminRole" NOT NULL,
    "status" "AdminStatus" NOT NULL DEFAULT 'ACTIVE',
    "member_id" UUID,
    "invitation_token_hash" CHAR(64),
    "invitation_expires_at" TIMESTAMPTZ(3),
    "invited_at" TIMESTAMPTZ(3) NOT NULL,
    "activated_at" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "two_factor_enabled" BOOLEAN NOT NULL DEFAULT false,
    "sessions_revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "terms_versions_version_key" ON "terms_versions"("version");

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_member_id_key" ON "admin_users"("member_id");

-- CreateIndex
CREATE INDEX "admin_users_role_status_idx" ON "admin_users"("role", "status");

-- AddForeignKey
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─── Regras na BD ──────────────────────────────────────────────────────────

-- UC-19 regra 3: as contas de administrador nunca são eliminadas.
CREATE TRIGGER admin_users_no_delete BEFORE DELETE ON "admin_users" FOR EACH ROW EXECUTE FUNCTION financial_records_block_delete();

-- Termos publicados não se alteram nem se apagam (uma nova versão substitui-os).
CREATE OR REPLACE FUNCTION terms_versions_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'published terms are immutable' USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER terms_versions_no_change BEFORE UPDATE OR DELETE ON "terms_versions" FOR EACH ROW EXECUTE FUNCTION terms_versions_immutable();
