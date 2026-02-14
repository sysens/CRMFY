import { PrismaClient } from "@prisma/client"

const prisma = new PrismaClient()

type RoleCountRow = {
  role: string
  count: bigint | number | string
}

function toNumber(value: bigint | number | string): number {
  if (typeof value === "bigint") return Number(value)
  if (typeof value === "number") return value
  return Number.parseInt(value, 10)
}

async function getRoleCounts() {
  const rows = await prisma.$queryRawUnsafe<RoleCountRow[]>(`
    SELECT "role"::text AS role, COUNT(*)::bigint AS count
    FROM "WorkspaceMember"
    GROUP BY "role"
    ORDER BY "role";
  `)

  return rows.map((row) => ({
    role: row.role,
    count: toNumber(row.count),
  }))
}

const migrationStatements: string[] = [
  `ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'custom';`,

  `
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
  `,

  `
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
  `,

  `
  UPDATE "WorkspaceMember" wm
  SET "customRoleId" = cr."id"
  FROM "CustomRole" cr
  WHERE wm."workspaceId" = cr."workspaceId"
    AND LOWER(cr."name") = 'admin'
    AND wm."role"::text = 'admin'
    AND wm."customRoleId" IS DISTINCT FROM cr."id";
  `,

  `
  UPDATE "WorkspaceMember" wm
  SET
    "role" = 'custom'::"Role",
    "customRoleId" = cr."id"
  FROM "CustomRole" cr
  WHERE wm."workspaceId" = cr."workspaceId"
    AND LOWER(cr."name") = 'custom'
    AND wm."role"::text <> 'admin';
  `,

  `
  DELETE FROM "CustomRole" cr
  WHERE LOWER(cr."name") IN ('agent', 'manager', 'member')
    AND NOT EXISTS (
      SELECT 1
      FROM "WorkspaceMember" wm
      WHERE wm."customRoleId" = cr."id"
    );
  `,

  `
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
  `,
]

async function main() {
  const before = await getRoleCounts()
  console.log("[roles:migrate] Before:", before)

  for (const statement of migrationStatements) {
    await prisma.$executeRawUnsafe(statement)
  }

  const after = await getRoleCounts()
  console.log("[roles:migrate] After:", after)
  console.log("[roles:migrate] Completed. Allowed system roles: admin, custom")
}

main()
  .catch((error) => {
    console.error("[roles:migrate] Failed:", error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
