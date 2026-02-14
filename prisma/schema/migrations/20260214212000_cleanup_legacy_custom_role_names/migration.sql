-- Ensure workspace-level admin role exists for admin member backfill.
INSERT INTO "CustomRole" ("id", "workspaceId", "name", "description", "isDefault", "createdAt", "updatedAt")
SELECT
  CONCAT('default_admin_', wm."workspaceId"),
  wm."workspaceId",
  'admin',
  'System admin role',
  true,
  NOW(),
  NOW()
FROM "WorkspaceMember" wm
GROUP BY wm."workspaceId"
ON CONFLICT ("workspaceId", "name") DO NOTHING;

-- Normalize all non-admin members to role=custom.
UPDATE "WorkspaceMember" wm
SET
  "role" = 'custom'::"Role"
WHERE wm."role"::text <> 'admin';

-- Remove legacy fixed role references from non-admin members.
UPDATE "WorkspaceMember" wm
SET "customRoleId" = NULL
FROM "CustomRole" cr
WHERE wm."customRoleId" = cr."id"
  AND wm."role"::text = 'custom'
  AND LOWER(cr."name") IN ('agent', 'manager', 'member', 'custom');

-- Normalize admin members customRoleId to admin role.
UPDATE "WorkspaceMember" wm
SET "customRoleId" = cr."id"
FROM "CustomRole" cr
WHERE wm."workspaceId" = cr."workspaceId"
  AND LOWER(cr."name") = 'admin'
  AND wm."role"::text = 'admin';

-- Remove legacy custom role names once they are no longer in use.
DELETE FROM "CustomRole" cr
WHERE LOWER(cr."name") IN ('agent', 'manager', 'member', 'custom')
  AND NOT EXISTS (
    SELECT 1
    FROM "WorkspaceMember" wm
    WHERE wm."customRoleId" = cr."id"
  );
