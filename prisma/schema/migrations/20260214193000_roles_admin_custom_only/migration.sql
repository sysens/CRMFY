-- Ensure new enum value exists before remapping legacy rows.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'custom';

-- Ensure workspace-level admin custom role exists.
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

-- Normalize admin members to admin custom role.
UPDATE "WorkspaceMember" wm
SET "customRoleId" = cr."id"
FROM "CustomRole" cr
WHERE wm."workspaceId" = cr."workspaceId"
  AND LOWER(cr."name") = 'admin'
  AND wm."role"::text = 'admin'
  AND wm."customRoleId" IS DISTINCT FROM cr."id";

-- Normalize all non-admin members to custom role.
UPDATE "WorkspaceMember" wm
SET
  "role" = 'custom'::"Role"
WHERE wm."role"::text <> 'admin';

-- Clear legacy fixed customRole references for non-admin members.
UPDATE "WorkspaceMember" wm
SET "customRoleId" = NULL
FROM "CustomRole" cr
WHERE wm."customRoleId" = cr."id"
  AND wm."role"::text = 'custom'
  AND LOWER(cr."name") IN ('agent', 'manager', 'member', 'custom');

-- Remove legacy custom role names once they are no longer in use.
DELETE FROM "CustomRole" cr
WHERE LOWER(cr."name") IN ('agent', 'manager', 'member', 'custom')
  AND NOT EXISTS (
    SELECT 1
    FROM "WorkspaceMember" wm
    WHERE wm."customRoleId" = cr."id"
  );

-- Finalize enum so only admin/custom remain.
DO $$
DECLARE
  has_manager BOOLEAN;
  has_agent BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'Role' AND e.enumlabel = 'manager'
  ) INTO has_manager;

  SELECT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'Role' AND e.enumlabel = 'agent'
  ) INTO has_agent;

  IF has_manager OR has_agent THEN
    ALTER TYPE "Role" RENAME TO "Role_old";
    CREATE TYPE "Role" AS ENUM ('admin', 'custom');

    ALTER TABLE "WorkspaceMember"
      ALTER COLUMN "role" TYPE "Role"
      USING (
        CASE
          WHEN "role"::text = 'admin' THEN 'admin'
          ELSE 'custom'
        END
      )::"Role";

    DROP TYPE "Role_old";
  END IF;
END $$;
