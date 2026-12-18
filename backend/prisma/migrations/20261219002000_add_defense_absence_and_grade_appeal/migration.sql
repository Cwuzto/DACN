-- CreateEnum
CREATE TYPE "DefenseAbsenceStatus" AS ENUM ('PENDING', 'APPROVED_EXCUSED', 'REJECTED', 'RESCHEDULED');

-- CreateEnum
CREATE TYPE "DefenseGradeAppealStatus" AS ENUM ('PENDING', 'UNDER_REVIEW', 'APPROVED_REGRADE', 'REJECTED', 'RESOLVED');




-- CreateTable
CREATE TABLE "defense_absence_requests" (
    "id" SERIAL NOT NULL,
    "registration_id" INTEGER NOT NULL,
    "semester_id" INTEGER NOT NULL,
    "student_id" INTEGER NOT NULL,
    "original_council_id" INTEGER,
    "supplementary_council_id" INTEGER,
    "reason" TEXT NOT NULL,
    "evidence_url" TEXT,
    "status" "DefenseAbsenceStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by_id" INTEGER,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "rescheduled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "defense_absence_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "defense_grade_appeals" (
    "id" SERIAL NOT NULL,
    "registration_id" INTEGER NOT NULL,
    "semester_id" INTEGER NOT NULL,
    "student_id" INTEGER NOT NULL,
    "published_score_snapshot" DOUBLE PRECISION,
    "reason" TEXT NOT NULL,
    "evidence_url" TEXT,
    "status" "DefenseGradeAppealStatus" NOT NULL DEFAULT 'PENDING',
    "academic_affairs_reviewed_by_id" INTEGER,
    "academic_affairs_note" TEXT,
    "academic_affairs_reviewed_at" TIMESTAMP(3),
    "final_reviewed_by_id" INTEGER,
    "final_reviewed_at" TIMESTAMP(3),
    "final_decision_note" TEXT,
    "updated_score_snapshot" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "defense_grade_appeals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "defense_absence_requests_registration_id_status_idx" ON "defense_absence_requests"("registration_id", "status");

-- CreateIndex
CREATE INDEX "defense_absence_requests_semester_id_status_idx" ON "defense_absence_requests"("semester_id", "status");

-- CreateIndex
CREATE INDEX "defense_absence_requests_student_id_idx" ON "defense_absence_requests"("student_id");

-- CreateIndex
CREATE INDEX "defense_grade_appeals_registration_id_status_idx" ON "defense_grade_appeals"("registration_id", "status");

-- CreateIndex
CREATE INDEX "defense_grade_appeals_semester_id_status_idx" ON "defense_grade_appeals"("semester_id", "status");

-- CreateIndex
CREATE INDEX "defense_grade_appeals_student_id_idx" ON "defense_grade_appeals"("student_id");

-- AddForeignKey
ALTER TABLE "defense_absence_requests" ADD CONSTRAINT "defense_absence_requests_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "topic_registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_absence_requests" ADD CONSTRAINT "defense_absence_requests_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_absence_requests" ADD CONSTRAINT "defense_absence_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_absence_requests" ADD CONSTRAINT "defense_absence_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_absence_requests" ADD CONSTRAINT "defense_absence_requests_original_council_id_fkey" FOREIGN KEY ("original_council_id") REFERENCES "councils"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_absence_requests" ADD CONSTRAINT "defense_absence_requests_supplementary_council_id_fkey" FOREIGN KEY ("supplementary_council_id") REFERENCES "councils"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_grade_appeals" ADD CONSTRAINT "defense_grade_appeals_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "topic_registrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_grade_appeals" ADD CONSTRAINT "defense_grade_appeals_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_grade_appeals" ADD CONSTRAINT "defense_grade_appeals_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_grade_appeals" ADD CONSTRAINT "defense_grade_appeals_academic_affairs_reviewed_by_id_fkey" FOREIGN KEY ("academic_affairs_reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defense_grade_appeals" ADD CONSTRAINT "defense_grade_appeals_final_reviewed_by_id_fkey" FOREIGN KEY ("final_reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
