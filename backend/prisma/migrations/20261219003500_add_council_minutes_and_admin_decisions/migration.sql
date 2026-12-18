-- CreateEnum
CREATE TYPE "AdministrativeDecisionType" AS ENUM ('COUNCIL_ESTABLISHMENT', 'GRADUATION_RESULT_RECOGNITION');

-- CreateEnum
CREATE TYPE "AdministrativeDecisionStatus" AS ENUM ('DRAFT', 'ISSUED', 'REVOKED');




-- CreateTable
CREATE TABLE "council_meeting_minutes" (
    "id" SERIAL NOT NULL,
    "council_id" INTEGER NOT NULL,
    "meeting_date" TIMESTAMP(3),
    "location" TEXT,
    "summary_text" TEXT NOT NULL,
    "conclusions_text" TEXT,
    "post_defense_revisions" JSONB,
    "secretary_confirmed_at" TIMESTAMP(3),
    "secretary_confirmed_by_id" INTEGER,
    "chair_approved_at" TIMESTAMP(3),
    "chair_approved_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "council_meeting_minutes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "administrative_decisions" (
    "id" SERIAL NOT NULL,
    "semester_id" INTEGER NOT NULL,
    "council_id" INTEGER,
    "decision_type" "AdministrativeDecisionType" NOT NULL,
    "decision_number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "signed_date" TIMESTAMP(3) NOT NULL,
    "signer_name" TEXT NOT NULL,
    "signer_title" TEXT NOT NULL DEFAULT 'VIỆN TRƯỞNG',
    "preamble_text" TEXT,
    "body_snapshot" JSONB NOT NULL,
    "status" "AdministrativeDecisionStatus" NOT NULL DEFAULT 'ISSUED',
    "issued_by_id" INTEGER NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoked_by_id" INTEGER,
    "revoke_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "administrative_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "council_meeting_minutes_council_id_key" ON "council_meeting_minutes"("council_id");

-- CreateIndex
CREATE UNIQUE INDEX "administrative_decisions_decision_number_key" ON "administrative_decisions"("decision_number");

-- CreateIndex
CREATE INDEX "administrative_decisions_semester_id_decision_type_status_idx" ON "administrative_decisions"("semester_id", "decision_type", "status");

-- CreateIndex
CREATE INDEX "administrative_decisions_council_id_idx" ON "administrative_decisions"("council_id");

-- AddForeignKey
ALTER TABLE "council_meeting_minutes" ADD CONSTRAINT "council_meeting_minutes_council_id_fkey" FOREIGN KEY ("council_id") REFERENCES "councils"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "council_meeting_minutes" ADD CONSTRAINT "council_meeting_minutes_secretary_confirmed_by_id_fkey" FOREIGN KEY ("secretary_confirmed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "council_meeting_minutes" ADD CONSTRAINT "council_meeting_minutes_chair_approved_by_id_fkey" FOREIGN KEY ("chair_approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "administrative_decisions" ADD CONSTRAINT "administrative_decisions_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "administrative_decisions" ADD CONSTRAINT "administrative_decisions_council_id_fkey" FOREIGN KEY ("council_id") REFERENCES "councils"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "administrative_decisions" ADD CONSTRAINT "administrative_decisions_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "administrative_decisions" ADD CONSTRAINT "administrative_decisions_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
