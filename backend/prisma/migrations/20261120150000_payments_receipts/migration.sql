-- CreateEnum
CREATE TYPE "PaymentPeriodicity" AS ENUM ('MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL', 'CUSTOM');

-- CreateEnum
CREATE TYPE "PaymentRejectionReason" AS ENUM ('ILLEGIBLE_PROOF', 'NOT_IN_STATEMENT', 'AMOUNT_MISMATCH', 'DUPLICATE_PROOF', 'OTHER');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('VALID', 'VOIDED', 'REFUNDED');

-- DropIndex
DROP INDEX "payments_member_id_idx";

-- DropIndex
-- Os nºs de recibo passam para a tabela "receipts" (com snapshot); os dados de demonstração são recriados pelo seed.
DROP INDEX "payments_receipt_number_key";

-- DropIndex
DROP INDEX "payments_status_idx";

-- AlterTable
ALTER TABLE "payments" DROP COLUMN "receipt_number",
ADD COLUMN     "cancelled_at" TIMESTAMPTZ(3),
ADD COLUMN     "confirmed_by_id" VARCHAR(60),
ADD COLUMN     "confirmed_by_name" VARCHAR(150),
ADD COLUMN     "destination_account_id" UUID,
ADD COLUMN     "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "notes" VARCHAR(500),
ADD COLUMN     "periodicity" "PaymentPeriodicity",
ADD COLUMN     "proof_content_type" VARCHAR(50),
ADD COLUMN     "proof_path" VARCHAR(255),
ADD COLUMN     "registered_by_id" VARCHAR(60),
ADD COLUMN     "registered_by_name" VARCHAR(150) NOT NULL DEFAULT 'Migração',
ADD COLUMN     "rejected_at" TIMESTAMPTZ(3),
ADD COLUMN     "rejected_by_name" VARCHAR(150),
ADD COLUMN     "rejection_details" VARCHAR(500),
ADD COLUMN     "rejection_reason" "PaymentRejectionReason",
ADD COLUMN     "resubmission_of_id" UUID,
ADD COLUMN     "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "void_reason" VARCHAR(500),
ADD COLUMN     "voided_at" TIMESTAMPTZ(3),
ADD COLUMN     "voided_by_name" VARCHAR(150);

-- Linhas existentes: total = Σ linhas; depois, sem valores por omissão.
UPDATE "payments" p SET "total" = COALESCE((SELECT SUM(l."amount") FROM "payment_lines" l WHERE l."payment_id" = p."id"), 0);
ALTER TABLE "payments" ALTER COLUMN "total" DROP DEFAULT, ALTER COLUMN "registered_by_name" DROP DEFAULT;

-- CreateTable
CREATE TABLE "fee_tables" (
    "id" UUID NOT NULL,
    "valid_from" DATE NOT NULL,
    "joining_fee" DECIMAL(14,2) NOT NULL,
    "monthly_due_worker" DECIMAL(14,2) NOT NULL,
    "monthly_due_student" DECIMAL(14,2) NOT NULL,
    "monthly_due_other" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_accounts" (
    "id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "bank" VARCHAR(80) NOT NULL,
    "holder" VARCHAR(150) NOT NULL,
    "iban" VARCHAR(34) NOT NULL,
    "account_number" VARCHAR(30),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "year" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "verification_code" CHAR(8) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'VALID',
    "status_changed_at" TIMESTAMPTZ(3),
    "status_reason" VARCHAR(500),

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_sequences" (
    "year" INTEGER NOT NULL,
    "last_number" INTEGER NOT NULL,

    CONSTRAINT "receipt_sequences_pkey" PRIMARY KEY ("year")
);

-- CreateIndex
CREATE UNIQUE INDEX "fee_tables_valid_from_key" ON "fee_tables"("valid_from");

-- CreateIndex
CREATE UNIQUE INDEX "bank_accounts_iban_key" ON "bank_accounts"("iban");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_payment_id_key" ON "receipts"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_number_key" ON "receipts"("number");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_verification_code_key" ON "receipts"("verification_code");

-- CreateIndex
CREATE INDEX "receipts_issued_at_idx" ON "receipts"("issued_at");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_year_sequence_key" ON "receipts"("year", "sequence");

-- CreateIndex
CREATE INDEX "payments_status_submitted_at_idx" ON "payments"("status", "submitted_at");

-- CreateIndex
CREATE INDEX "payments_member_id_status_idx" ON "payments"("member_id", "status");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_destination_account_id_fkey" FOREIGN KEY ("destination_account_id") REFERENCES "bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- RN-07: nenhum registo financeiro é eliminado; o recibo não muda de número nem de conteúdo.
CREATE OR REPLACE FUNCTION financial_records_block_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is a financial record and cannot be deleted', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payments_no_delete BEFORE DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION financial_records_block_delete();
CREATE TRIGGER receipts_no_delete BEFORE DELETE ON "receipts" FOR EACH ROW EXECUTE FUNCTION financial_records_block_delete();

CREATE OR REPLACE FUNCTION receipts_block_content_changes() RETURNS trigger AS $$
BEGIN
  IF NEW."number" IS DISTINCT FROM OLD."number"
     OR NEW."payment_id" IS DISTINCT FROM OLD."payment_id"
     OR NEW."year" IS DISTINCT FROM OLD."year"
     OR NEW."sequence" IS DISTINCT FROM OLD."sequence"
     OR NEW."issued_at" IS DISTINCT FROM OLD."issued_at"
     OR NEW."verification_code" IS DISTINCT FROM OLD."verification_code"
     OR NEW."snapshot" IS DISTINCT FROM OLD."snapshot" THEN
    RAISE EXCEPTION 'receipt content is immutable (only the status may change)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER receipts_immutable_content BEFORE UPDATE ON "receipts" FOR EACH ROW EXECUTE FUNCTION receipts_block_content_changes();
