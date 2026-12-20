-- Synchronize permission_group_permissions for VIEN_TRUONG and GIAO_VU with DEFAULT_GROUPS
-- and bump permission_version for affected users so active JWT/auth caches invalidate immediately.

-- 1. VIEN_TRUONG: remove school-level administrative decision & assignment decision publish permissions
DELETE FROM permission_group_permissions pgp
USING permission_groups pg, permissions p
WHERE pgp.permission_group_id = pg.id
  AND pgp.permission_id = p.id
  AND pg.code = 'VIEN_TRUONG'
  AND p.code IN (
    'PROJECT_ASSIGNMENT_PUBLISH',
    'ADMINISTRATIVE_DECISION_ISSUE'
  );

-- 2. GIAO_VU: grant secretary administrative & publication permissions
INSERT INTO permission_group_permissions (permission_group_id, permission_id)
SELECT pg.id, p.id
FROM permission_groups pg
CROSS JOIN permissions p
WHERE pg.code = 'GIAO_VU'
  AND p.code IN (
    'PROJECT_ASSIGNMENT_PUBLISH',
    'ADMINISTRATIVE_DECISION_ISSUE',
    'DEFENSE_SCHEDULE_PUBLISH',
    'PUBLIC_ANNOUNCEMENT_MANAGE'
  )
ON CONFLICT (permission_group_id, permission_id) DO NOTHING;

-- 3. GIAO_VU: remove academic/professional review permissions
DELETE FROM permission_group_permissions pgp
USING permission_groups pg, permissions p
WHERE pgp.permission_group_id = pg.id
  AND pgp.permission_id = p.id
  AND pg.code = 'GIAO_VU'
  AND p.code IN (
    'RUBRIC_MANAGE',
    'DEFENSE_SCOREBOOK_RETURN',
    'OUTLINE_REVIEW',
    'BM03_STOP_REVIEW',
    'BM04_REVIEW',
    'BM04_REJECTION_REVIEW',
    'SIGNATURE_APPEAL_REVIEW'
  );

-- 4. Bump permission_version for all users in VIEN_TRUONG or GIAO_VU
UPDATE users
SET permission_version = permission_version + 1
WHERE id IN (
  SELECT DISTINCT upg.user_id
  FROM user_permission_groups upg
  JOIN permission_groups pg ON pg.id = upg.permission_group_id
  WHERE pg.code IN ('VIEN_TRUONG', 'GIAO_VU')
);
