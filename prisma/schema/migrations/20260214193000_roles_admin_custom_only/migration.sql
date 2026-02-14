-- Ensure new enum value exists before remapping legacy rows.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'custom';

-- Ensure workspace-level admin custom role exists.
INSERT INTO "CustomRole" ("id", "workspaceId", "name", "description", "isDefault", "createdAt", "updatedAt")
SELECT
  CONCAT('legacy_admin_', wm."workspaceId"),
  wm."workspaceId",
  'admin',
  'Migrated default admin role',
  true,
  NOW(),
  NOW()
FROM "WorkspaceMember" wm
GROUP BY wm."workspaceId"
ON CONFLICT ("workspaceId", "name") DO NOTHING;

-- Ensure workspace-level manager custom role exists for legacy manager members.
INSERT INTO "CustomRole" ("id", "workspaceId", "name", "description", "isDefault", "createdAt", "updatedAt")
SELECT
  CONCAT('legacy_manager_', wm."workspaceId"),
  wm."workspaceId",
  'manager',
  'Migrated legacy manager role',
  false,
  NOW(),
  NOW()
FROM "WorkspaceMember" wm
WHERE wm."role"::text = 'manager'
GROUP BY wm."workspaceId"
ON CONFLICT ("workspaceId", "name") DO NOTHING;

-- Ensure workspace-level member custom role exists for legacy agent/custom members.
INSERT INTO "CustomRole" ("id", "workspaceId", "name", "description", "isDefault", "createdAt", "updatedAt")
SELECT
  CONCAT('legacy_member_', wm."workspaceId"),
  wm."workspaceId",
  'member',
  'Migrated legacy member role',
  false,
  NOW(),
  NOW()
FROM "WorkspaceMember" wm
WHERE wm."role"::text IN ('agent', 'custom')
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

-- Convert legacy manager members to custom + manager custom role.
UPDATE "WorkspaceMember" wm
SET
  "role" = 'custom'::"Role",
  "customRoleId" = cr."id"
FROM "CustomRole" cr
WHERE wm."workspaceId" = cr."workspaceId"
  AND LOWER(cr."name") = 'manager'
  AND wm."role"::text = 'manager';

-- Convert legacy agent members to custom + member custom role.
UPDATE "WorkspaceMember" wm
SET
  "role" = 'custom'::"Role",
  "customRoleId" = cr."id"
FROM "CustomRole" cr
WHERE wm."workspaceId" = cr."workspaceId"
  AND LOWER(cr."name") = 'member'
  AND wm."role"::text = 'agent';

-- Backfill customRoleId for custom members without customRole.
UPDATE "WorkspaceMember" wm
SET "customRoleId" = cr."id"
FROM "CustomRole" cr
WHERE wm."workspaceId" = cr."workspaceId"
  AND LOWER(cr."name") = 'member'
  AND wm."role"::text = 'custom'
  AND wm."customRoleId" IS NULL;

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
