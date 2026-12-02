-- UC-13 a UC-16: actividades (rascunhos, publicação, cancelamento), ingressos
-- numerados, reservas do portal, reembolsos e conversão em donativo.

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('ISSUED', 'VOIDED', 'REFUNDED');

-- AlterTable
ALTER TABLE "activities" RENAME COLUMN "summary" TO "description";
ALTER TABLE "activities" ALTER COLUMN "description" SET DEFAULT '',
ADD COLUMN     "cancellation_reason" VARCHAR(500),
ADD COLUMN     "cancelled_at" TIMESTAMPTZ(3),
ADD COLUMN     "cancelled_by_name" VARCHAR(150),
ADD COLUMN     "max_per_purchase" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "published_at" TIMESTAMPTZ(3),
ALTER COLUMN "starts_at" DROP NOT NULL,
ALTER COLUMN "ends_at" DROP NOT NULL,
ALTER COLUMN "location" SET DEFAULT '',
ALTER COLUMN "city" SET DEFAULT '',
ALTER COLUMN "city" SET DATA TYPE VARCHAR(120),
ALTER COLUMN "sales_start_at" DROP NOT NULL,
ALTER COLUMN "sales_end_at" DROP NOT NULL;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "donation_at" TIMESTAMPTZ(3),
ADD COLUMN     "donation_by_name" VARCHAR(150),
ADD COLUMN     "donation_note" VARCHAR(500),
ADD COLUMN     "expired_at" TIMESTAMPTZ(3),
ADD COLUMN     "payer_email" VARCHAR(254),
ADD COLUMN     "refund_date" DATE,
ADD COLUMN     "refund_method" "PaymentMethod",
ADD COLUMN     "refund_proof_path" VARCHAR(255),
ADD COLUMN     "refund_proof_type" VARCHAR(50),
ADD COLUMN     "refund_reason" VARCHAR(500),
ADD COLUMN     "refund_reference" VARCHAR(100),
ADD COLUMN     "refund_request_reason" VARCHAR(500),
ADD COLUMN     "refund_requested_at" TIMESTAMPTZ(3),
ADD COLUMN     "refunded_at" TIMESTAMPTZ(3),
ADD COLUMN     "refunded_by_name" VARCHAR(150),
ADD COLUMN     "reservation_expires_at" TIMESTAMPTZ(3),
ALTER COLUMN "method" DROP NOT NULL,
ALTER COLUMN "paid_at" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ticket_types" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "requires_dues_up_to_date" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "tickets" (
    "id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "year" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "payment_id" UUID NOT NULL,
    "payment_line_id" UUID NOT NULL,
    "ticket_type_id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "ticket_type_name" VARCHAR(60) NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "holder_name" VARCHAR(150) NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "TicketStatus" NOT NULL DEFAULT 'ISSUED',
    "status_changed_at" TIMESTAMPTZ(3),

    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_sequences" (
    "year" INTEGER NOT NULL,
    "last_number" INTEGER NOT NULL,

    CONSTRAINT "ticket_sequences_pkey" PRIMARY KEY ("year")
);

-- CreateIndex
CREATE UNIQUE INDEX "tickets_number_key" ON "tickets"("number");

-- CreateIndex
CREATE INDEX "tickets_activity_id_status_idx" ON "tickets"("activity_id", "status");

-- CreateIndex
CREATE INDEX "tickets_payment_id_idx" ON "tickets"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "tickets_year_sequence_key" ON "tickets"("year", "sequence");

-- CreateIndex
CREATE INDEX "payments_status_reservation_expires_at_idx" ON "payments"("status", "reservation_expires_at");

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_payment_line_id_fkey" FOREIGN KEY ("payment_line_id") REFERENCES "payment_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_ticket_type_id_fkey" FOREIGN KEY ("ticket_type_id") REFERENCES "ticket_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Dados existentes ──────────────────────────────────────────────────────

-- Actividades já publicadas: data de publicação = criação.
UPDATE "activities" SET "published_at" = "created_at" WHERE "publication" <> 'DRAFT';

-- Ingressos das compras já confirmadas (ou anuladas depois de confirmadas),
-- numerados por ano de confirmação (Luanda), pela ordem de confirmação.
WITH units AS (
  SELECT p."id" AS payment_id, pl."id" AS line_id, pl."ticket_type_id", tt."activity_id",
         COALESCE(pl."ticket_type_name", tt."name") AS type_name,
         ROUND(pl."amount" / pl."quantity", 2) AS price,
         p."payer_name", p."confirmed_at", p."status", g.n,
         EXTRACT(YEAR FROM p."confirmed_at" AT TIME ZONE 'Africa/Luanda')::int AS y
  FROM "payments" p
  JOIN "payment_lines" pl ON pl."payment_id" = p."id" AND pl."type" = 'TICKET'
  JOIN "ticket_types" tt ON tt."id" = pl."ticket_type_id"
  CROSS JOIN LATERAL generate_series(1, pl."quantity") AS g(n)
  WHERE p."status" IN ('CONFIRMED', 'VOIDED') AND p."confirmed_at" IS NOT NULL
), numbered AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY y ORDER BY confirmed_at, payment_id, line_id, n) AS seq FROM units
)
INSERT INTO "tickets" ("id", "number", "year", "sequence", "payment_id", "payment_line_id", "ticket_type_id",
                       "activity_id", "ticket_type_name", "price", "holder_name", "issued_at", "status")
SELECT gen_random_uuid(), 'ING ' || y || '/' || LPAD(seq::text, 6, '0'), y, seq, payment_id, line_id,
       ticket_type_id, activity_id, type_name, price, payer_name, confirmed_at,
       (CASE WHEN status = 'VOIDED' THEN 'VOIDED' ELSE 'ISSUED' END)::"TicketStatus"
FROM numbered;

INSERT INTO "ticket_sequences" ("year", "last_number")
SELECT "year", MAX("sequence") FROM "tickets" GROUP BY "year";

-- ─── Regras na BD (RN-07) ──────────────────────────────────────────────────

-- Ingressos nunca são apagados (a função já existe para pagamentos e recibos).
CREATE TRIGGER tickets_block_delete BEFORE DELETE ON "tickets" FOR EACH ROW EXECUTE FUNCTION financial_records_block_delete();

-- O conteúdo do ingresso é imutável: só o estado muda (anulado, reembolsado).
CREATE OR REPLACE FUNCTION tickets_block_content_changes() RETURNS trigger AS $$
BEGIN
  IF NEW."number" IS DISTINCT FROM OLD."number"
     OR NEW."year" IS DISTINCT FROM OLD."year"
     OR NEW."sequence" IS DISTINCT FROM OLD."sequence"
     OR NEW."payment_id" IS DISTINCT FROM OLD."payment_id"
     OR NEW."payment_line_id" IS DISTINCT FROM OLD."payment_line_id"
     OR NEW."ticket_type_id" IS DISTINCT FROM OLD."ticket_type_id"
     OR NEW."activity_id" IS DISTINCT FROM OLD."activity_id"
     OR NEW."ticket_type_name" IS DISTINCT FROM OLD."ticket_type_name"
     OR NEW."price" IS DISTINCT FROM OLD."price"
     OR NEW."holder_name" IS DISTINCT FROM OLD."holder_name"
     OR NEW."issued_at" IS DISTINCT FROM OLD."issued_at" THEN
    RAISE EXCEPTION 'ticket content is immutable (only the status may change)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tickets_immutable_content BEFORE UPDATE ON "tickets" FOR EACH ROW EXECUTE FUNCTION tickets_block_content_changes();
