-- Align school-level decision signers (Hiệu trưởng / Phó Hiệu trưởng) and add DEFENSE_ELIGIBILITY
ALTER TYPE "AdministrativeDecisionType" ADD VALUE IF NOT EXISTS 'DEFENSE_ELIGIBILITY';

ALTER TABLE "topic_assignment_decisions"
ADD COLUMN IF NOT EXISTS "signer_name" TEXT,
ADD COLUMN IF NOT EXISTS "signer_title" TEXT NOT NULL DEFAULT 'HIỆU TRƯỞNG';

ALTER TABLE "administrative_decisions"
ALTER COLUMN "signer_title" SET DEFAULT 'HIỆU TRƯỞNG';

-- Align display names of system permission groups (preserve internal codes VIEN_TRUONG & GIAO_VU)
UPDATE "permission_groups"
SET "name" = 'Giám đốc chương trình',
    "description" = 'Quyền điều hành chuyên môn của Giám đốc chương trình kiêm Giảng viên hướng dẫn'
WHERE "code" = 'VIEN_TRUONG';

UPDATE "permission_groups"
SET "name" = 'Thư ký',
    "description" = 'Quyền hành chính - học vụ của Thư ký chương trình / Viện (tổng hợp danh sách, nhập Số QĐ & tải bản scan Quyết định cấp Trường, hồ sơ lưu chiểu)'
WHERE "code" = 'GIAO_VU';
