-- Cleanup legacy workspace role names from CustomRole and WorkspaceMember links.
-- Goal:
-- 1) Keep system enum role as admin/custom only.
-- 2) Never keep reserved custom role names (agent/manager/member/custom) as active custom roles.
-- 3) Ensure admin members are linked to workspace admin custom role.

-- Ensure non-admin enum values are normalized to custom.
UPDATE "WorkspaceMember"
SET "role" = 'custom'::"Role"
WHERE "role"::text <> 'admin';

-- Ensure each admin member is linked to workspace admin custom role.
WITH admin_roles AS (
  SELECT DISTINCT ON ("workspaceId")
    id,
    "workspaceId"
  FROM "CustomRole"
  WHERE LOWER("name") = 'admin'
  ORDER BY "workspaceId", "createdAt" ASC
)
UPDATE "WorkspaceMember" wm
SET
  "customRoleId" = ar.id,
  "updatedAt" = NOW()
FROM admin_roles ar
WHERE wm."workspaceId" = ar."workspaceId"
  AND wm."role" = 'admin'::"Role"
  AND wm."customRoleId" IS DISTINCT FROM ar.id;

-- Remove links to reserved legacy custom role names from members.
UPDATE "WorkspaceMember" wm
SET
  "customRoleId" = NULL,
  "updatedAt" = NOW()
FROM "CustomRole" cr
WHERE wm."customRoleId" = cr.id
  AND LOWER(cr."name") IN ('agent', 'manager', 'member', 'custom');

-- Delete reserved legacy custom roles if no member uses them anymore.
DELETE FROM "CustomRole" cr
WHERE LOWER(cr."name") IN ('agent', 'manager', 'member', 'custom')
  AND NOT EXISTS (
    SELECT 1
    FROM "WorkspaceMember" wm
    WHERE wm."customRoleId" = cr.id
  );
