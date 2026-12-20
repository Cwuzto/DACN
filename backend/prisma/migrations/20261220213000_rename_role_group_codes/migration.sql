-- Rename system permission group codes:
--   VIEN_TRUONG -> GIAM_DOC_CHUONG_TRINH
--   GIAO_VU     -> THU_KY
-- and bump permission_version for affected users so active JWT/auth caches invalidate immediately.

-- 1. Rename VIEN_TRUONG to GIAM_DOC_CHUONG_TRINH if GIAM_DOC_CHUONG_TRINH does not already exist
UPDATE permission_groups
SET code = 'GIAM_DOC_CHUONG_TRINH'
WHERE code = 'VIEN_TRUONG'
  AND NOT EXISTS (
    SELECT 1 FROM permission_groups WHERE code = 'GIAM_DOC_CHUONG_TRINH'
  );

-- 2. Rename GIAO_VU to THU_KY if THU_KY does not already exist
UPDATE permission_groups
SET code = 'THU_KY'
WHERE code = 'GIAO_VU'
  AND NOT EXISTS (
    SELECT 1 FROM permission_groups WHERE code = 'THU_KY'
  );

-- 3. Bump permission_version for all users in GIAM_DOC_CHUONG_TRINH or THU_KY
UPDATE users
SET permission_version = permission_version + 1
WHERE id IN (
  SELECT DISTINCT upg.user_id
  FROM user_permission_groups upg
  JOIN permission_groups pg ON pg.id = upg.permission_group_id
  WHERE pg.code IN ('GIAM_DOC_CHUONG_TRINH', 'THU_KY')
);
