-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "MemberOccupation" AS ENUM ('WORKER', 'STUDENT', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'VOIDED', 'TO_REFUND', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'BANK_DEPOSIT', 'MULTICAIXA_EXPRESS', 'POS', 'CASH');

-- CreateEnum
CREATE TYPE "PaymentOrigin" AS ENUM ('ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "PaymentLineType" AS ENUM ('JOINING_FEE', 'MONTHLY_DUE', 'TICKET');

-- CreateEnum
CREATE TYPE "ActivityPublication" AS ENUM ('DRAFT', 'PUBLISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ActivityCategory" AS ENUM ('FUNDRAISING', 'TRAINING', 'SOCIAL', 'AWARENESS', 'SPORTS', 'OTHER');

-- CreateTable
CREATE TABLE "members" (
    "id" UUID NOT NULL,
    "member_number" SERIAL NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "email" VARCHAR(254),
    "occupation" "MemberOccupation" NOT NULL,
    "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "admission_date" TIMESTAMPTZ(3) NOT NULL,
    "legacy_joining_fee_paid" BOOLEAN NOT NULL DEFAULT false,
    "legacy_dues_paid_through" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "member_id" UUID,
    "payer_name" VARCHAR(150) NOT NULL,
    "payer_phone" VARCHAR(20),
    "payer_member_number" INTEGER,
    "method" "PaymentMethod" NOT NULL,
    "reference" VARCHAR(100),
    "origin" "PaymentOrigin" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "paid_at" TIMESTAMPTZ(3) NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(3),
    "receipt_number" VARCHAR(20),
    "possible_duplicate" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_lines" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "type" "PaymentLineType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "period_month" DATE,
    "ticket_type_id" UUID,
    "quantity" INTEGER,
    "activity_title" VARCHAR(160),
    "ticket_type_name" VARCHAR(60),

    CONSTRAINT "payment_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "category" "ActivityCategory" NOT NULL,
    "summary" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "location" VARCHAR(200) NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "poster_path" VARCHAR(255),
    "capacity" INTEGER,
    "sales_start_at" TIMESTAMPTZ(3) NOT NULL,
    "sales_end_at" TIMESTAMPTZ(3) NOT NULL,
    "publication" "ActivityPublication" NOT NULL DEFAULT 'DRAFT',
    "visible_in_portal" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_types" (
    "id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "quantity" INTEGER,
    "members_only" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ticket_types_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "members_member_number_key" ON "members"("member_number");

-- CreateIndex
CREATE UNIQUE INDEX "members_email_key" ON "members"("email");

-- CreateIndex
CREATE INDEX "members_status_idx" ON "members"("status");

-- CreateIndex
CREATE INDEX "members_admission_date_idx" ON "members"("admission_date");

-- CreateIndex
CREATE UNIQUE INDEX "payments_receipt_number_key" ON "payments"("receipt_number");

-- CreateIndex
CREATE INDEX "payments_status_idx" ON "payments"("status");

-- CreateIndex
CREATE INDEX "payments_submitted_at_idx" ON "payments"("submitted_at" DESC);

-- CreateIndex
CREATE INDEX "payments_confirmed_at_idx" ON "payments"("confirmed_at");

-- CreateIndex
CREATE INDEX "payments_member_id_idx" ON "payments"("member_id");

-- CreateIndex
CREATE INDEX "payments_reference_idx" ON "payments"("reference");

-- CreateIndex
CREATE INDEX "payment_lines_ticket_type_id_idx" ON "payment_lines"("ticket_type_id");

-- CreateIndex
CREATE INDEX "payment_lines_type_period_month_idx" ON "payment_lines"("type", "period_month");

-- CreateIndex
CREATE UNIQUE INDEX "payment_lines_payment_id_position_key" ON "payment_lines"("payment_id", "position");

-- CreateIndex
CREATE INDEX "activities_starts_at_idx" ON "activities"("starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_types_activity_id_name_key" ON "ticket_types"("activity_id", "name");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_lines" ADD CONSTRAINT "payment_lines_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_lines" ADD CONSTRAINT "payment_lines_ticket_type_id_fkey" FOREIGN KEY ("ticket_type_id") REFERENCES "ticket_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_types" ADD CONSTRAINT "ticket_types_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
