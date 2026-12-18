-- AlterTable
ALTER TABLE "administrative_decisions"
ADD COLUMN "signed_pdf_asset_id" TEXT,
ADD COLUMN "signed_pdf_uploaded_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "administrative_decisions_signed_pdf_asset_id_idx" ON "administrative_decisions"("signed_pdf_asset_id");

-- AddForeignKey
ALTER TABLE "administrative_decisions"
ADD CONSTRAINT "administrative_decisions_signed_pdf_asset_id_fkey"
FOREIGN KEY ("signed_pdf_asset_id") REFERENCES "stored_assets"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
