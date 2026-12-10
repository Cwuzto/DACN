-- AlterTable: bm04_evaluations
ALTER TABLE "bm04_evaluations"
ADD COLUMN IF NOT EXISTS "advisor_score" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "advisor_score_updated_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "advisor_score_updated_by_id" INTEGER;

-- AlterTable: defense_results
ALTER TABLE "defense_results"
ADD COLUMN IF NOT EXISTS "council_average_score" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "advisor_score_snapshot" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "advisor_weight" DOUBLE PRECISION NOT NULL DEFAULT 0.2,
ADD COLUMN IF NOT EXISTS "council_weight" DOUBLE PRECISION NOT NULL DEFAULT 0.8;

-- AlterTable: result_publication_items
ALTER TABLE "result_publication_items"
ADD COLUMN IF NOT EXISTS "advisor_score_snapshot" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "council_average_score_snapshot" DOUBLE PRECISION;

