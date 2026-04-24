-- Prepare adaptive org-unit scope migration
-- This migration is intentionally non-destructive and only:
-- - creates WorkspaceStructureMode enum when missing
-- - adds ROOT to OrgUnitType when missing
--
-- It must run before 20260422234500_adaptive_org_unit_scope because
-- PostgreSQL does not allow using a freshly added enum value in the
-- same transaction where the value is introduced.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WorkspaceStructureMode') THEN
    CREATE TYPE "WorkspaceStructureMode" AS ENUM ('FLAT', 'DEPARTMENT_ONLY', 'BRANCH_DEPARTMENT', 'CUSTOM');
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrgUnitType') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_enum AS enum_value
      JOIN pg_type AS enum_type ON enum_type.oid = enum_value.enumtypid
      WHERE enum_type.typname = 'OrgUnitType'
        AND enum_value.enumlabel = 'ROOT'
    ) THEN
      ALTER TYPE "OrgUnitType" ADD VALUE 'ROOT';
    END IF;
  ELSE
    CREATE TYPE "OrgUnitType" AS ENUM ('ROOT', 'BRANCH', 'DEPARTMENT', 'TEAM', 'POSITION', 'CUSTOM');
  END IF;
END $$;
