-- CreateEnum
CREATE TYPE "MemberCondition" AS ENUM ('HEMOPHILIA_A', 'HEMOPHILIA_B', 'SICKLE_CELL', 'VON_WILLEBRAND');

-- CreateEnum
CREATE TYPE "GuardianRelationship" AS ENUM ('FATHER', 'MOTHER', 'TUTOR', 'OTHER');

-- CreateEnum
CREATE TYPE "InactivationCause" AS ENUM ('WITHDRAWAL', 'DEATH', 'EXCLUSION', 'OTHER');

-- AlterTable
ALTER TABLE "members" ADD COLUMN     "address" VARCHAR(250) NOT NULL,
ADD COLUMN     "birth_date" DATE NOT NULL,
ADD COLUMN     "conditions" "MemberCondition"[],
ADD COLUMN     "family_hemophilia" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "family_hemophilia_details" VARCHAR(150),
ADD COLUMN     "family_sickle_cell" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "family_sickle_cell_details" VARCHAR(150),
ADD COLUMN     "guardian_email" VARCHAR(254),
ADD COLUMN     "guardian_name" VARCHAR(150),
ADD COLUMN     "guardian_phone" VARCHAR(20),
ADD COLUMN     "guardian_relationship" "GuardianRelationship",
ADD COLUMN     "health_data_consent_at" TIMESTAMPTZ(3),
ADD COLUMN     "id_document_number" VARCHAR(30),
ADD COLUMN     "municipality_id" INTEGER NOT NULL,
ADD COLUMN     "name_normalized" VARCHAR(150) NOT NULL,
ADD COLUMN     "nationality" CHAR(2) NOT NULL DEFAULT 'AO',
ADD COLUMN     "notes" VARCHAR(1000),
ADD COLUMN     "occupation_other" VARCHAR(100),
ADD COLUMN     "phone_alt" VARCHAR(20),
ADD COLUMN     "photo_path" VARCHAR(255),
ADD COLUMN     "province_id" INTEGER NOT NULL,
ADD COLUMN     "search_text" TEXT NOT NULL,
ADD COLUMN     "signed_form_path" VARCHAR(255);

-- CreateTable
CREATE TABLE "member_status_changes" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "from_status" "MemberStatus" NOT NULL,
    "to_status" "MemberStatus" NOT NULL,
    "effective_date" DATE NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "inactivation_cause" "InactivationCause",
    "changed_by" VARCHAR(150) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provinces" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(60) NOT NULL,

    CONSTRAINT "provinces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "municipalities" (
    "id" SERIAL NOT NULL,
    "province_id" INTEGER NOT NULL,
    "name" VARCHAR(80) NOT NULL,

    CONSTRAINT "municipalities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" VARCHAR(60) NOT NULL,
    "result" VARCHAR(10) NOT NULL DEFAULT 'SUCCESS',
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" VARCHAR(60),
    "actor_id" VARCHAR(60),
    "actor_name" VARCHAR(150) NOT NULL,
    "ip_address" VARCHAR(45),
    "user_agent" TEXT,
    "details" JSONB,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "member_status_changes_member_id_effective_date_idx" ON "member_status_changes"("member_id", "effective_date");

-- CreateIndex
CREATE UNIQUE INDEX "provinces_name_key" ON "provinces"("name");

-- CreateIndex
CREATE UNIQUE INDEX "municipalities_province_id_name_key" ON "municipalities"("province_id", "name");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_occurred_at_idx" ON "audit_logs"("entity_type", "entity_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_action_occurred_at_idx" ON "audit_logs"("action", "occurred_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "members_id_document_number_key" ON "members"("id_document_number");

-- CreateIndex
CREATE INDEX "members_name_normalized_birth_date_idx" ON "members"("name_normalized", "birth_date");

-- CreateIndex
CREATE INDEX "members_province_id_municipality_id_idx" ON "members"("province_id", "municipality_id");

-- AddForeignKey
ALTER TABLE "members" ADD CONSTRAINT "members_province_id_fkey" FOREIGN KEY ("province_id") REFERENCES "provinces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "members" ADD CONSTRAINT "members_municipality_id_fkey" FOREIGN KEY ("municipality_id") REFERENCES "municipalities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_status_changes" ADD CONSTRAINT "member_status_changes_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "municipalities" ADD CONSTRAINT "municipalities_province_id_fkey" FOREIGN KEY ("province_id") REFERENCES "provinces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Auditoria imutável (UC-A05): a tabela é append-only. Qualquer UPDATE ou
-- DELETE é rejeitado pela própria base de dados, mesmo por um administrador
-- da aplicação. (TRUNCATE continua possível para o seed de desenvolvimento.)
CREATE OR REPLACE FUNCTION audit_logs_block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% not allowed)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_block_changes();
