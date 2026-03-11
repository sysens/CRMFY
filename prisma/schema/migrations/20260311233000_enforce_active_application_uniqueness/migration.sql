CREATE UNIQUE INDEX IF NOT EXISTS "Application_workspace_contact_university_program_active_key"
ON "Application" ("workspaceId", "contactId", "universityId", "programId")
WHERE "status" NOT IN ('REJECTED', 'CANCELLED');
