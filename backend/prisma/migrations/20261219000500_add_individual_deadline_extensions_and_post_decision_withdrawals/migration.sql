-- CreateEnum
CREATE TYPE "DeadlineMilestoneType" AS ENUM ('BM01_OUTLINE', 'BM01_REVISION', 'BM02_SUBMISSION', 'BM04_SUBMISSION');

-- CreateEnum
CREATE TYPE "DeadlineExtensionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "PostDecisionWithdrawalStatus" AS ENUM ('PENDING_ADVISOR', 'PENDING_INSTITUTE', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "individual_deadline_extensions" (
    "id" SERIAL NOT NULL,
    "registration_id" INTEGER NOT NULL,
    "semester_id" INTEGER NOT NULL,
    "milestone_type" "DeadlineMilestoneType" NOT NULL,
    "original_deadline" TIMESTAMP(3),
    "requested_deadline" TIMESTAMP(3) NOT NULL,
    "approved_deadline" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "evidence_url" TEXT,
    "status" "DeadlineExtensionStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by_id" INTEGER NOT NULL,
    "reviewed_by_id" INTEGER,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "individual_deadline_extensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post_decision_withdrawal_requests" (
    "id" SERIAL NOT NULL,
    "registration_id" INTEGER NOT NULL,
    "semester_id" INTEGER NOT NULL,
    "student_id" INTEGER NOT NULL,
    "request_type" TEXT NOT NULL DEFAULT 'WITHDRAW',
    "reason" TEXT NOT NULL,
    "evidence_url" TEXT,
    "status" "PostDecisionWithdrawalStatus" NOT NULL DEFAULT 'PENDING_ADVISOR',
    "advisor_id" INTEGER,
    "advisor_comment" TEXT,
    "advisor_confirmed_at" TIMESTAMP(3),
    "academic_affairs_reviewed_by_id" INTEGER,
    "academic_affairs_note" TEXT,
    "academic_affairs_reviewed_at" TIMESTAMP(3),
    "decision_number" TEXT,
    "final_reviewed_by_id" INTEGER,
    "final_reviewed_at" TIMESTAMP(3),
    "final_review_note" TEXT,
    "previous_status" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "post_decision_withdrawal_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "individual_deadline_extensions_registration_id_milestone_ty_idx" ON "individual_deadline_extensions"("registration_id", "milestone_type", "status");

-- CreateIndex
CREATE INDEX "individual_deadline_extensions_semester_id_status_idx" ON "individual_deadline_extensions"("semester_id", "status");

-- CreateIndex
CREATE INDEX "individual_deadline_extensions_requested_by_id_idx" ON "individual_deadline_extensions"("requested_by_id");

-- CreateIndex
CREATE INDEX "individual_deadline_extensions_reviewed_by_id_idx" ON "individual_deadline_extensions"("reviewed_by_id");

-- CreateIndex
CREATE INDEX "post_decision_withdrawal_requests_registration_id_status_idx" ON "post_decision_withdrawal_requests"("registration_id", "status");

-- CreateIndex
CREATE INDEX "post_decision_withdrawal_requests_semester_id_status_idx" ON "post_decision_withdrawal_requests"("semester_id", "status");

-- CreateIndex
CREATE INDEX "post_decision_withdrawal_requests_student_id_idx" ON "post_decision_withdrawal_requests"("student_id");

-- CreateIndex
CREATE INDEX "post_decision_withdrawal_requests_advisor_id_status_idx" ON "post_decision_withdrawal_requests"("advisor_id", "status");

-- AddForeignKey
ALTER TABLE "individual_deadline_extensions" ADD CONSTRAINT "individual_deadline_extensions_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "topic_registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "individual_deadline_extensions" ADD CONSTRAINT "individual_deadline_extensions_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "individual_deadline_extensions" ADD CONSTRAINT "individual_deadline_extensions_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "individual_deadline_extensions" ADD CONSTRAINT "individual_deadline_extensions_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_decision_withdrawal_requests" ADD CONSTRAINT "post_decision_withdrawal_requests_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "topic_registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_decision_withdrawal_requests" ADD CONSTRAINT "post_decision_withdrawal_requests_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_decision_withdrawal_requests" ADD CONSTRAINT "post_decision_withdrawal_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_decision_withdrawal_requests" ADD CONSTRAINT "post_decision_withdrawal_requests_advisor_id_fkey" FOREIGN KEY ("advisor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_decision_withdrawal_requests" ADD CONSTRAINT "post_decision_withdrawal_requests_academic_affairs_reviewe_fkey" FOREIGN KEY ("academic_affairs_reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_decision_withdrawal_requests" ADD CONSTRAINT "post_decision_withdrawal_requests_final_reviewed_by_id_fkey" FOREIGN KEY ("final_reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

