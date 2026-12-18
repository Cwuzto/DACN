-- AlterEnum
ALTER TYPE "StoredDocumentType" ADD VALUE IF NOT EXISTS 'ARCHIVE_EXPORT_ZIP';

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "ArchiveExportJobStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'EXPIRED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "ArchiveExportScope" AS ENUM ('SINGLE', 'SELECTED', 'COUNCIL', 'SEMESTER');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable: project_archives
ALTER TABLE "project_archives"
ADD COLUMN IF NOT EXISTS "window_reopened_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "window_reopened_by_id" INTEGER,
ADD COLUMN IF NOT EXISTS "window_reopened_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "window_reopen_reason" TEXT;

-- CreateTable: archive_export_jobs
CREATE TABLE IF NOT EXISTS "archive_export_jobs" (
    "id" TEXT NOT NULL,
    "semester_id" INTEGER,
    "council_id" INTEGER,
    "requested_by_id" INTEGER NOT NULL,
    "scope" "ArchiveExportScope" NOT NULL,
    "filter_payload" JSONB NOT NULL,
    "status" "ArchiveExportJobStatus" NOT NULL DEFAULT 'PENDING',
    "total_items" INTEGER NOT NULL DEFAULT 0,
    "processed_items" INTEGER NOT NULL DEFAULT 0,
    "file_size_bytes" BIGINT,
    "result_asset_id" TEXT,
    "error_message" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "archive_export_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "archive_export_jobs_requested_by_id_created_at_idx" ON "archive_export_jobs"("requested_by_id", "created_at");
CREATE INDEX IF NOT EXISTS "archive_export_jobs_status_expires_at_idx" ON "archive_export_jobs"("status", "expires_at");

-- AddForeignKey: project_archives
DO $$ BEGIN
    ALTER TABLE "project_archives" ADD CONSTRAINT "project_archives_window_reopened_by_id_fkey" FOREIGN KEY ("window_reopened_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey: archive_export_jobs
DO $$ BEGIN
    ALTER TABLE "archive_export_jobs" ADD CONSTRAINT "archive_export_jobs_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "archive_export_jobs" ADD CONSTRAINT "archive_export_jobs_council_id_fkey" FOREIGN KEY ("council_id") REFERENCES "councils"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "archive_export_jobs" ADD CONSTRAINT "archive_export_jobs_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "archive_export_jobs" ADD CONSTRAINT "archive_export_jobs_result_asset_id_fkey" FOREIGN KEY ("result_asset_id") REFERENCES "stored_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
