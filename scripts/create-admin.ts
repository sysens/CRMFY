import { ensureAdminFixture } from "./lib/create-admin-fixture"

async function main() {
  console.log("Creating/Updating admin user...")

  const result = await ensureAdminFixture()

  console.log("Admin user created/updated successfully!")
  console.log("================================")
  console.log("Email:", result.email)
  console.log("Workspace:", result.workspaceName)
  console.log("Workspace ID:", result.workspaceId)
  console.log("================================")
}

main().catch((error: Error) => {
  console.error(error)
  process.exitCode = 1
})
