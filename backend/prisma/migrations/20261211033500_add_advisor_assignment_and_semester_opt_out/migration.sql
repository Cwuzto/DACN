-- AlterTable: semesters
ALTER TABLE "semesters"
ADD COLUMN IF NOT EXISTS "assigned_topic_registration_days" INTEGER NOT NULL DEFAULT 5;

-- CreateEnum: AdvisorAssignmentStatus
DO $$ BEGIN
    CREATE TYPE "AdvisorAssignmentStatus" AS ENUM ('ASSIGNED', 'TOPIC_REGISTERED', 'CANCELLED', 'EXPIRED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum: OptOutRequestStatus
DO $$ BEGIN
    CREATE TYPE "OptOutRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable: student_advisor_assignments
CREATE TABLE IF NOT EXISTS "student_advisor_assignments" (
    "id" SERIAL NOT NULL,
    "semester_id" INTEGER NOT NULL,
    "student_id" INTEGER NOT NULL,
    "mentor_id" INTEGER NOT NULL,
    "project_catalog_id" INTEGER,
    "status" "AdvisorAssignmentStatus" NOT NULL DEFAULT 'ASSIGNED',
    "assigned_by_id" INTEGER NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registration_deadline" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_advisor_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable: semester_opt_out_requests
CREATE TABLE IF NOT EXISTS "semester_opt_out_requests" (
    "id" SERIAL NOT NULL,
    "semester_id" INTEGER NOT NULL,
    "student_id" INTEGER NOT NULL,
    "enrollment_id" INTEGER,
    "reason" TEXT NOT NULL,
    "status" "OptOutRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by_id" INTEGER,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "semester_opt_out_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: student_advisor_assignments
CREATE UNIQUE INDEX IF NOT EXISTS "student_advisor_assignments_student_id_semester_id_key" ON "student_advisor_assignments"("student_id", "semester_id");
CREATE INDEX IF NOT EXISTS "student_advisor_assignments_semester_id_mentor_id_status_idx" ON "student_advisor_assignments"("semester_id", "mentor_id", "status");
CREATE INDEX IF NOT EXISTS "student_advisor_assignments_semester_id_status_registration_deadline_idx" ON "student_advisor_assignments"("semester_id", "status", "registration_deadline");

-- CreateIndex: semester_opt_out_requests
CREATE INDEX IF NOT EXISTS "semester_opt_out_requests_semester_id_status_idx" ON "semester_opt_out_requests"("semester_id", "status");
CREATE INDEX IF NOT EXISTS "semester_opt_out_requests_student_id_semester_id_status_idx" ON "semester_opt_out_requests"("student_id", "semester_id", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_opt_out_pending_per_student_semester" ON "semester_opt_out_requests"("student_id", "semester_id") WHERE "status" = 'PENDING';

-- AddForeignKey: student_advisor_assignments
DO $$ BEGIN
    ALTER TABLE "student_advisor_assignments" ADD CONSTRAINT "student_advisor_assignments_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    ALTER TABLE "student_advisor_assignments" ADD CONSTRAINT "student_advisor_assignments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    ALTER TABLE "student_advisor_assignments" ADD CONSTRAINT "student_advisor_assignments_mentor_id_fkey" FOREIGN KEY ("mentor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    ALTER TABLE "student_advisor_assignments" ADD CONSTRAINT "student_advisor_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    ALTER TABLE "student_advisor_assignments" ADD CONSTRAINT "student_advisor_assignments_project_catalog_id_fkey" FOREIGN KEY ("project_catalog_id") REFERENCES "project_catalogs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey: semester_opt_out_requests
DO $$ BEGIN
    ALTER TABLE "semester_opt_out_requests" ADD CONSTRAINT "semester_opt_out_requests_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    ALTER TABLE "semester_opt_out_requests" ADD CONSTRAINT "semester_opt_out_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    ALTER TABLE "semester_opt_out_requests" ADD CONSTRAINT "semester_opt_out_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    ALTER TABLE "semester_opt_out_requests" ADD CONSTRAINT "semester_opt_out_requests_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "student_project_enrollments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

