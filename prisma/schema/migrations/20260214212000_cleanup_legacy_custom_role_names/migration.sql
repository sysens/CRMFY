-- Ensure workspace-level default custom role exists.
INSERT INTO "CustomRole" ("id", "workspaceId", "name", "description", "isDefault", "createdAt", "updatedAt")
SELECT
  CONCAT('default_custom_', wm."workspaceId"),
  wm."workspaceId",
  'custom',
  'Default custom role',
  false,
  NOW(),
  NOW()
FROM "WorkspaceMember" wm
GROUP BY wm."workspaceId"
ON CONFLICT ("workspaceId", "name") DO NOTHING;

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

-- Normalize all non-admin members to role=custom and customRoleId=custom role.
UPDATE "WorkspaceMember" wm
SET
  "role" = 'custom'::"Role",
  "customRoleId" = cr."id"
FROM "CustomRole" cr
WHERE wm."workspaceId" = cr."workspaceId"
  AND LOWER(cr."name") = 'custom'
  AND wm."role"::text <> 'admin';

-- Normalize admin members customRoleId to admin role.
UPDATE "WorkspaceMember" wm
SET "customRoleId" = cr."id"
FROM "CustomRole" cr
WHERE wm."workspaceId" = cr."workspaceId"
  AND LOWER(cr."name") = 'admin'
  AND wm."role"::text = 'admin';

-- Remove legacy custom role names once they are no longer in use.
DELETE FROM "CustomRole" cr
WHERE LOWER(cr."name") IN ('agent', 'manager', 'member')
  AND NOT EXISTS (
    SELECT 1
    FROM "WorkspaceMember" wm
    WHERE wm."customRoleId" = cr."id"
  );
